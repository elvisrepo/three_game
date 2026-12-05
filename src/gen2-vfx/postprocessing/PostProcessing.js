import {
  RenderPipeline,
  RenderTarget,
  DepthTexture,
  NodeMaterial,
  Vector2,
  Color,
  HalfFloatType,
  NoToneMapping,
  ColorManagement
} from 'three/webgpu';
import {
  pass,
  texture,
  uniform,
  renderOutput,
  convertToTexture,
  vec4
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { createDistortionNode } from './DistortionShader.js';
import { createGradeNode } from './GradeShader.js';
import { compositeOutput } from './overlay.js';
import { LAYER } from '../core/Layers.js';
import { frame } from '../core/FrameUniforms.js';
import { settings } from '../config/settings.js';

const DISTORTION_CLEAR = new Color(0.5, 0.5, 0.0);
// Cap bloom's base input resolution (mip 0 runs at half of this -> max 480x270).
// Matches the 960x540 capture harness 1:1 while avoiding 4x wasted bloom fill at 1080p+.
const BLOOM_MAX_WIDTH = 960;
const BLOOM_MAX_HEIGHT = 540;

/**
 * The full WebGPU + TSL render pipeline.
 *
 * Per frame:
 *   1. depth prepass  — opaque WORLD layer into a half-res hardware DepthTexture
 *                       (`frame.uSceneDepth`), which VFX shaders sample via `softFade`
 *   2. distortion     — DISTORTION layer into a half-res HalfFloat offset buffer
 *                       cleared to (0.5, 0.5, 0.0, 0.0)
 *   3. RenderPipeline — scene pass (linear HDR) → distortion → bloom (capped 960×540)
 *                       → renderOutput (ACES + exposure + sRGB) → convertToTexture
 *                       → grade (CA, contrast/lift/gain/sat/temp, vignette, flash, grain)
 *
 * Passes 1 and 2 run at half resolution: both are only ever read as smooth,
 * low-frequency data, so full resolution would be wasted fill rate.
 */
export class PostProcessing {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.gl = renderer.gl;
    this.scene = scene;
    this.camera = camera;

    const size = this.gl.getSize(new Vector2());
    const pixelRatio = this.gl.getPixelRatio();
    const width = Math.max(2, Math.floor(size.x * pixelRatio));
    const height = Math.max(2, Math.floor(size.y * pixelRatio));
    const halfW = Math.max(2, Math.floor(width / 2));
    const halfH = Math.max(2, Math.floor(height / 2));

    this._cssW = size.x;
    this._cssH = size.y;
    this._pixelRatio = pixelRatio;
    this._clearColor = new Color();
    this._depthRenderedThisFrame = false;

    frame.uCameraNear.value = camera.near;
    frame.uCameraFar.value = camera.far;
    frame.uResolution.value.set(width, height);

    /* ---- auxiliary half-res prepass buffers ---- */
    const depthTexture = new DepthTexture(halfW, halfH);
    depthTexture.isRenderTargetTexture = true;
    depthTexture.name = 'SceneDepth';

    this.depthTarget = new RenderTarget(halfW, halfH, {
      depthBuffer: true,
      depthTexture,
      samples: 0
    });
    this.depthTarget.texture.generateMipmaps = false;

    this.depthMaterial = new NodeMaterial();
    this.depthMaterial.name = 'SceneDepthPrepass';
    this.depthMaterial.colorWrite = false;
    this.depthMaterial.depthWrite = true;
    this.depthMaterial.depthTest = true;
    this.depthMaterial.fog = false;
    this.depthMaterial.lights = false;
    this.depthMaterial.toneMapped = false;
    this.depthMaterial.fragmentNode = vec4(0.0);

    frame.uSceneDepth.value = depthTexture;

    this.distortionTarget = new RenderTarget(halfW, halfH, {
      type: HalfFloatType,
      depthBuffer: true,
      samples: 0
    });
    this.distortionTarget.texture.generateMipmaps = false;
    this.distortionTarget.texture.name = 'DistortionBuffer';

    /* ---- RenderPipeline + TSL graph ---- */
    this.pipeline = new RenderPipeline(this.gl);
    // Output tone mapping + sRGB encoding run explicitly via `renderOutput` before `grade`.
    this.pipeline.outputColorTransform = false;

    this.scenePass = pass(scene, camera, { samples: 0 });
    this.scenePass.setSize(width, height);

    const sceneColor = this.scenePass.getTextureNode('output');
    const distortionTex = texture(this.distortionTarget.texture);

    const post = settings.post;
    this._uDistortionScale = uniform(post.enabled ? post.distortion : 0);
    const distortedHDR = createDistortionNode(sceneColor, distortionTex, this._uDistortionScale);

    this.bloomNode = bloom(
      distortedHDR,
      post.bloomStrength * 3.0, // x3: UnrealBloomPass composites at 3x strength, BloomNode at 1x
      post.bloomRadius,
      post.bloomThreshold
    );
    this._resizeBloom(width, height);

    this._uBloomEnabled = uniform(post.enabled && post.bloomStrength > 0.001 ? 1.0 : 0.0);
    const hdr = vec4(distortedHDR.rgb.add(this.bloomNode.rgb.mul(this._uBloomEnabled)), 1.0);

    // Tone mapping (ACESFilmic + live toneMappingExposure) + sRGB conversion happen here;
    // baking once via convertToTexture lets CA sample 3 offset UVs without re-evaluating HDR/bloom.
    this._displayTex = convertToTexture(renderOutput(hdr));

    this._gradeUniforms = {
      uTime: uniform(0.0),
      uAberration: uniform(post.enabled ? post.chromaticAberration : 0),
      uVignette: uniform(post.enabled ? post.vignette : 0),
      uContrast: uniform(post.enabled ? post.contrast : 1),
      uSaturation: uniform(post.enabled ? post.saturation : 1),
      uTemperature: uniform(post.enabled ? post.temperature : 0),
      uLift: uniform(post.lift),
      uGain: uniform(post.gain),
      uGrain: uniform(post.enabled ? post.grain : 0),
      uFlashColor: uniform(new Color(1, 1, 1)),
      uFlashStrength: uniform(0.0)
    };

    this._overlay = uniform(0);
    this.pipeline.outputNode = compositeOutput(createGradeNode(this._displayTex, this._gradeUniforms),
      this._displayTex, distortedHDR.a, this._overlay);
    this.pipeline.needsUpdate = true;
  }

  _resizeBloom(pixelWidth, pixelHeight) {
    const capScale = Math.min(
      BLOOM_MAX_WIDTH / Math.max(1, pixelWidth),
      BLOOM_MAX_HEIGHT / Math.max(1, pixelHeight)
    );
    this.bloomNode.setResolutionScale(Math.min(0.5, 0.5 * capScale));
  }

  /** Opaque hardware depth prepass (`LAYER.WORLD`) feeding `frame.uSceneDepth`. */
  _renderDepth() {
    const gl = this.gl;
    const scene = this.scene;
    const camera = this.camera;

    const previousBackground = scene.background;
    const previousOverride = scene.overrideMaterial;
    const previousTarget = gl.getRenderTarget();
    const previousAutoClear = gl.autoClear;
    const mask = camera.layers.mask;
    gl.getClearColor(this._clearColor);
    const previousAlpha = gl.getClearAlpha();

    scene.background = null;
    scene.overrideMaterial = this.depthMaterial;
    camera.layers.set(LAYER.WORLD);
    gl.autoClear = true;
    gl.setRenderTarget(this.depthTarget);
    gl.setClearColor(0x000000, 1);
    gl.render(scene, camera);

    scene.background = previousBackground;
    scene.overrideMaterial = previousOverride;
    camera.layers.mask = mask;
    gl.autoClear = previousAutoClear;
    gl.setClearColor(this._clearColor, previousAlpha);
    gl.setRenderTarget(previousTarget);
  }

  /** Screen-space refraction offsets (`LAYER.DISTORTION`), cleared to (0.5, 0.5, 0, 0). */
  _renderDistortion() {
    const gl = this.gl;
    const scene = this.scene;
    const camera = this.camera;

    const previousBackground = scene.background;
    const previousTarget = gl.getRenderTarget();
    const previousAutoClear = gl.autoClear;
    const mask = camera.layers.mask;
    gl.getClearColor(this._clearColor);
    const previousAlpha = gl.getClearAlpha();

    scene.background = null;
    camera.layers.set(LAYER.DISTORTION);
    gl.autoClear = true;
    gl.setRenderTarget(this.distortionTarget);
    gl.setClearColor(DISTORTION_CLEAR, 0); // 0.5 = "no offset", alpha 0 = no coverage
    gl.render(scene, camera);

    scene.background = previousBackground;
    camera.layers.mask = mask;
    gl.autoClear = previousAutoClear;
    gl.setClearColor(this._clearColor, previousAlpha);
    gl.setRenderTarget(previousTarget);
  }

  /** Push editor values into the passes. Called once per frame. */
  sync(elapsed, flash) {
    const post = settings.post;

    this.bloomNode.strength.value = post.enabled ? post.bloomStrength * 3.0 : 0;
    this.bloomNode.radius.value = post.bloomRadius;
    this.bloomNode.threshold.value = post.bloomThreshold;
    this._uBloomEnabled.value = post.enabled && post.bloomStrength > 0.001 ? 1.0 : 0.0;

    const u = this._gradeUniforms;
    u.uTime.value = elapsed;
    u.uAberration.value = post.enabled ? post.chromaticAberration : 0;
    u.uVignette.value = post.enabled ? post.vignette : 0;
    u.uContrast.value = post.enabled ? post.contrast : 1;
    u.uSaturation.value = post.enabled ? post.saturation : 1;
    u.uTemperature.value = post.enabled ? post.temperature : 0;
    u.uLift.value = post.lift;
    u.uGain.value = post.gain;
    u.uGrain.value = post.enabled ? post.grain : 0;
    u.uFlashStrength.value = flash.strength;
    u.uFlashColor.value.copy(flash.color);

    this._uDistortionScale.value = post.enabled ? post.distortion : 0;
  }

  /**
   * Compile `root`'s WebGPU pipelines against the linear HDR `scenePass` target
   * so the first rendered frame matches the precompiled attachment format.
   *
   * @returns {Promise} resolves once every pipeline is compiled
   */
  async compileAsync(root = this.scene) {
    const gl = this.gl;
    const previousTarget = gl.getRenderTarget();
    const previousMRT = gl.getMRT();
    const previousToneMapping = gl.toneMapping;
    const previousColorSpace = gl.outputColorSpace;

    gl.setRenderTarget(this.scenePass.renderTarget);
    gl.setMRT(this.scenePass.getMRT());
    gl.toneMapping = NoToneMapping;
    gl.outputColorSpace = ColorManagement.workingColorSpace;
    try {
      await gl.compileAsync(root, this.camera, this.scene);
    } finally {
      gl.toneMapping = previousToneMapping;
      gl.outputColorSpace = previousColorSpace;
      gl.setMRT(previousMRT);
      gl.setRenderTarget(previousTarget);
    }
  }

  /**
   * Run the opaque hardware depth prepass (`LAYER.WORLD`) feeding `frame.uSceneDepth`.
   * Call before `abilities.preRender()` so offscreen ability passes read this frame's
   * depth; `render()` then skips re-rendering depth on that frame.
   */
  renderDepth() {
    this._renderDepth();
    this._depthRenderedThisFrame = true;
  }

  render(overlay = false) {
    this._overlay.value = overlay ? 1 : 0;
    if (!this._depthRenderedThisFrame) {
      this._renderDepth();
    }
    this._depthRenderedThisFrame = false;
    this._renderDistortion();
    this.gl.setRenderTarget(null);
    this.pipeline.render();
  }

  resize(width, height, pixelRatio = this.gl.getPixelRatio()) {
    this.setSize(width, height, pixelRatio);
  }

  setSize(width, height, pixelRatio = this.gl.getPixelRatio()) {
    if (
      width === this._cssW &&
      height === this._cssH &&
      Math.abs(pixelRatio - this._pixelRatio) < 1e-4
    ) {
      return;
    }
    this._cssW = width;
    this._cssH = height;
    this._pixelRatio = pixelRatio;

    const w = Math.max(2, Math.floor(width * pixelRatio));
    const h = Math.max(2, Math.floor(height * pixelRatio));
    const halfW = Math.max(2, Math.floor(w / 2));
    const halfH = Math.max(2, Math.floor(h / 2));

    frame.uResolution.value.set(w, h);

    // RenderPipeline / PassNode / RTTNode auto-track renderer.getDrawingBufferSize().
    this._resizeBloom(w, h);
    this.depthTarget.setSize(halfW, halfH);
    this.distortionTarget.setSize(halfW, halfH);
  }

  dispose() {
    this.depthTarget.depthTexture?.dispose();
    this.depthTarget.dispose();
    this.distortionTarget.dispose();
    this.depthMaterial.dispose();
    this.scenePass.dispose();
    this.bloomNode.dispose();
    this._displayTex.renderTarget?.dispose();
    this._displayTex._quadMesh?.material?.dispose();
    this.pipeline.dispose();
  }
}
