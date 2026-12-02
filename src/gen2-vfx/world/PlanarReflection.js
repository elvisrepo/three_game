import {
  OrthographicCamera,
  RenderTarget,
  QuadMesh,
  NodeMaterial,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Vector2,
  Vector3,
  Color
} from 'three/webgpu';
import { Fn, vec2, uv, clamp, texture, uniform } from 'three/tsl';
import { LAYER } from '../core/Layers.js';

// Matches 960x540 half-res captures 1:1 (480x270) while trimming 44% fill at 720p/1080p.
const MAX_WIDTH = 480;
const MAX_HEIGHT = 270;

// Project reflection clip coords into WebGPU top-left [0, 1] RenderTarget UVs
// (NDC y = +1 -> v = 0, NDC y = -1 -> v = 1).
const _bias = new Matrix4().set(
  0.5, 0.0, 0.0, 0.5,
  0.0, -0.5, 0.0, 0.5,
  0.0, 0.0, 0.5, 0.5,
  0.0, 0.0, 0.0, 1.0
);

const _camPos = new Vector3();
const _camDir = new Vector3();
const _camUp = new Vector3();
const _lookAt = new Vector3();

/** Build a 7-tap (5 linear-filtered taps) separable Gaussian blur material in linear HDR space. */
function createBlurMaterial(srcTexture, stepX, stepY, label) {
  const mat = new NodeMaterial();
  mat.name = label;
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.fog = false;
  mat.lights = false;
  mat.toneMapped = false;

  const tDiffuse = texture(srcTexture);
  const uStep = uniform(new Vector2(stepX, stepY));

  mat.fragmentNode = Fn(() => {
    const vUv = uv();
    const s1 = uStep.mul(1.384615);
    const s2 = uStep.mul(3.230769);
    const uvMin = vec2(0.001);
    const uvMax = vec2(0.999);

    const sum = tDiffuse.sample(vUv).mul(0.227027).toVar();
    sum.addAssign(tDiffuse.sample(clamp(vUv.add(s1), uvMin, uvMax)).mul(0.316216));
    sum.addAssign(tDiffuse.sample(clamp(vUv.sub(s1), uvMin, uvMax)).mul(0.316216));
    sum.addAssign(tDiffuse.sample(clamp(vUv.add(s2), uvMin, uvMax)).mul(0.070270));
    sum.addAssign(tDiffuse.sample(clamp(vUv.sub(s2), uvMin, uvMax)).mul(0.070270));
    return sum;
  })();

  mat._uStep = uStep;
  return mat;
}

/**
 * Half-resolution blurred planar reflection pass for the polished y = 0 floor.
 *
 * Uses a right-handed camera mirrored across y = 0 (no triangle winding flip,
 * no clipping-plane shader recompiles) projected directly via `uReflectionMatrix`.
 * An anisotropic separable blur (stronger vertically than horizontally) mimics
 * glossy marble specular elongation of candles, runes, and spells cheaply.
 */
export class PlanarReflection {
  constructor(renderer) {
    this.renderer = renderer;
    this.gl = renderer.gl;

    const size = this.gl.getSize(new Vector2());
    const pr = this.gl.getPixelRatio();
    const { w, h } = this._targetDims(size.x, size.y, pr);

    const opts = {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0
    };

    this.targetA = new RenderTarget(w, h, opts);
    this.targetA.texture.generateMipmaps = false;
    this.targetA.texture.name = 'PlanarReflectionA';

    this.targetB = new RenderTarget(w, h, {
      ...opts,
      depthBuffer: false
    });
    this.targetB.texture.generateMipmaps = false;
    this.targetB.texture.name = 'PlanarReflectionB';

    this.reflectCamera = new OrthographicCamera();
    this.reflectCamera.layers.enable(LAYER.WORLD);
    this.reflectCamera.layers.enable(LAYER.VFX);

    this.textureMatrix = new Matrix4();
    this.uniforms = {
      uReflectionMap: texture(this.targetA.texture),
      uReflectionMatrix: uniform(this.textureMatrix)
    };

    // Dedicated fullscreen QuadMesh + 4 per-pass separable blur NodeMaterials
    // (separate uniform buffers & fixed src textures prevent WebGPU hazards).
    const invW = 1 / w;
    const invH = 1 / h;
    this._blurQuad = new QuadMesh();
    this._blurQuad.name = 'PlanarReflectionBlurQuad';
    this._blurPasses = [
      {
        mat: createBlurMaterial(this.targetA.texture, invW * 0.85, 0, 'PlanarReflectionBlurH1'),
        target: this.targetB,
        scaleX: 0.85,
        scaleY: 0
      },
      {
        mat: createBlurMaterial(this.targetB.texture, 0, invH * 2.1, 'PlanarReflectionBlurV1'),
        target: this.targetA,
        scaleX: 0,
        scaleY: 2.1
      },
      {
        mat: createBlurMaterial(this.targetA.texture, invW * 0.65, 0, 'PlanarReflectionBlurH2'),
        target: this.targetB,
        scaleX: 0.65,
        scaleY: 0
      },
      {
        mat: createBlurMaterial(this.targetB.texture, 0, invH * 3.0, 'PlanarReflectionBlurV2'),
        target: this.targetA,
        scaleX: 0,
        scaleY: 3.0
      }
    ];

    this._width = w;
    this._height = h;
    this._clearColor = new Color();
    this._prevObjects = [];
    this._prevStates = [];
  }

  _targetDims(cssWidth, cssHeight, pixelRatio) {
    const adaptiveCap = Math.min(1, pixelRatio);
    const maxW = Math.max(64, Math.floor(MAX_WIDTH * adaptiveCap));
    const maxH = Math.max(64, Math.floor(MAX_HEIGHT * adaptiveCap));
    const rawW = Math.max(64, Math.floor(cssWidth * pixelRatio * 0.5));
    const rawH = Math.max(64, Math.floor(cssHeight * pixelRatio * 0.5));
    const scale = Math.min(1, maxW / rawW, maxH / rawH);
    return {
      w: Math.max(64, Math.floor(rawW * scale)),
      h: Math.max(64, Math.floor(rawH * scale))
    };
  }

  setSize(cssWidth, cssHeight, pixelRatio) {
    const { w, h } = this._targetDims(cssWidth, cssHeight, pixelRatio);
    if (w === this._width && h === this._height) return;
    this._width = w;
    this._height = h;
    this.targetA.setSize(w, h);
    this.targetB.setSize(w, h);

    const invW = 1 / w;
    const invH = 1 / h;
    for (let i = 0; i < this._blurPasses.length; i++) {
      const pass = this._blurPasses[i];
      pass.mat._uStep.value.set(invW * pass.scaleX, invH * pass.scaleY);
    }
  }

  /**
   * Sync `reflectCamera` and `textureMatrix` to the current frame's `mainCamera`.
   * Can be invoked before `abilities.preRender` (e.g. Orbital volume pass) as well
   * as automatically inside `render()`.
   *
   * @param {THREE.OrthographicCamera} mainCamera
   */
  updateCamera(mainCamera) {
    // Mirror mainCamera across y = 0 while keeping right-handed basis:
    //   pos' = (x, -y, z), forward' = (fx, -fy, fz), up' = (-ux, uy, -uz)
    mainCamera.updateMatrixWorld();
    _camPos.setFromMatrixPosition(mainCamera.matrixWorld);
    mainCamera.getWorldDirection(_camDir);
    _camUp.set(0, 1, 0).applyQuaternion(mainCamera.quaternion);

    const rc = this.reflectCamera;
    rc.coordinateSystem = mainCamera.coordinateSystem;
    rc.near = mainCamera.near;
    rc.far = mainCamera.far;
    rc.projectionMatrix.copy(mainCamera.projectionMatrix);
    rc.projectionMatrixInverse.copy(mainCamera.projectionMatrixInverse);

    rc.position.set(_camPos.x, -_camPos.y, _camPos.z);
    rc.up.set(-_camUp.x, _camUp.y, -_camUp.z).normalize();
    _lookAt.set(
      rc.position.x + _camDir.x,
      rc.position.y - _camDir.y,
      rc.position.z + _camDir.z
    );
    rc.lookAt(_lookAt);
    rc.updateMatrixWorld(true);
    rc.matrixWorldInverse.copy(rc.matrixWorld).invert();

    // Project floor world position directly into WebGPU reflection texture UV
    this.textureMatrix
      .copy(_bias)
      .multiply(rc.projectionMatrix)
      .multiply(rc.matrixWorldInverse);
  }

  /**
   * Render the mirrored scene into `targetA` and blur it for glossy marble reflections.
   *
   * @param {THREE.Scene} scene
   * @param {THREE.OrthographicCamera} mainCamera
   * @param {THREE.Object3D[]} [hiddenObjects] objects hidden during the reflection draw (e.g. the floor)
   */
  render(scene, mainCamera, hiddenObjects = []) {
    const gl = this.gl;

    this.updateCamera(mainCamera);

    // Hide the floor (and any excluded helpers) for the mirror capture
    const prevObjects = this._prevObjects;
    const prevStates = this._prevStates;
    prevObjects.length = 0;
    prevStates.length = 0;
    for (let i = 0; i < hiddenObjects.length; i++) {
      const obj = hiddenObjects[i];
      if (!obj) continue;
      prevObjects.push(obj);
      prevStates.push(obj.visible);
      obj.visible = false;
    }

    const prevTarget = gl.getRenderTarget();
    const prevAutoClear = gl.autoClear;
    gl.getClearColor(this._clearColor);
    const prevAlpha = gl.getClearAlpha();

    gl.autoClear = true;
    gl.setRenderTarget(this.targetA);
    gl.setClearColor(0x03060f, 1);
    gl.render(scene, this.reflectCamera);

    // Restore visibility immediately
    for (let i = 0; i < prevObjects.length; i++) {
      prevObjects[i].visible = prevStates[i];
    }

    // Two-pass anisotropic separable blur (horizontal gentle, vertical elongated)
    for (let i = 0; i < this._blurPasses.length; i++) {
      const pass = this._blurPasses[i];
      this._blurQuad.material = pass.mat;
      gl.setRenderTarget(pass.target);
      this._blurQuad.render(gl);
    }

    gl.setClearColor(this._clearColor, prevAlpha);
    gl.autoClear = prevAutoClear;
    gl.setRenderTarget(prevTarget);
  }

  async compileAsync(scene) {
    const gl = this.gl;
    const previousTarget = gl.getRenderTarget();
    gl.setRenderTarget(this.targetA);
    try {
      await gl.compileAsync(scene, this.reflectCamera);
    } finally {
      gl.setRenderTarget(previousTarget);
    }
  }

  dispose() {
    this.targetA.dispose();
    this.targetB.dispose();
    for (let i = 0; i < this._blurPasses.length; i++) {
      this._blurPasses[i].mat.dispose();
    }
  }
}
