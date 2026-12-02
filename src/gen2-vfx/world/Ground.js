import {
  Group,
  Mesh,
  CircleGeometry,
  LatheGeometry,
  MeshStandardNodeMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  Matrix4,
  DataTexture,
  RGBAFormat
} from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  vec4,
  abs,
  clamp,
  dot,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  select,
  smoothstep,
  uniform,
  varying,
  positionLocal,
  modelWorldMatrix,
  cameraPosition,
  materialColor,
  materialRoughness,
  materialMetalness
} from 'three/tsl';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { hash11, snoise3, fbm3 } from '../shaders/tsl/noise.js';
import { safePow, safeNorm3, safeDiv } from '../shaders/tsl/safe.js';
import { createStandardNodeOverlayMaterial } from '../materials/nodeShaderHelper.js';
import { LAYER } from '../core/Layers.js';

/** Radius of the circular polished marble arena floor, metres. */
const ARENA_RADIUS = 15.25;

/** Optional stone texture maps (kept compatible with the Editor toggle). */
const TEXTURE_URLS = {
  map: new URL('../../cinematic-vfx/textures/color.jpg', import.meta.url).href,
  normalMap: new URL('../../cinematic-vfx/textures/normal.jpg', import.meta.url).href,
  roughnessMap: new URL('../../cinematic-vfx/textures/roughness.jpg', import.meta.url).href,
  aoMap: new URL('../../cinematic-vfx/textures/ao.jpg', import.meta.url).href
};

/** 1x1 black fallback texture so uniforms are always valid even without optional passes. */
function makeBlackTexture() {
  const tex = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Bridge a legacy `{ value }` uniform holder (e.g. `RuneCircle.uniforms`) directly
 * onto a TSL `UniformNode` so mutating `holder.value = ...` (even after `ground.update()`,
 * e.g. from `abilities.update()`) writes synchronously into the live TSL uniform node.
 */
function bindLiveUniform(holder, fallbackVal) {
  const initial = holder ? holder.value : fallbackVal;
  const node = uniform(initial);
  if (holder) {
    Object.defineProperty(holder, 'value', {
      get: () => node.value,
      set: (v) => {
        node.value = v;
      },
      enumerable: true,
      configurable: true
    });
  }
  return node;
}

/** Subtle dark raised stone rim ringing the far edge of the arena (r ~14.9..16.0 m). */
function buildArenaRimGeometry() {
  const r0 = ARENA_RADIUS - 0.35;
  const pts = [
    new Vector2(r0, 0.0),
    new Vector2(r0 + 0.14, 0.05),
    new Vector2(r0 + 0.24, 0.22),
    new Vector2(r0 + 0.38, 0.27),
    new Vector2(r0 + 0.85, 0.25),
    new Vector2(r0 + 1.15, 0.08),
    new Vector2(r0 + 1.25, -0.35),
    new Vector2(r0, -0.35)
  ];
  const geo = new LatheGeometry(pts, 128);
  geo.computeVertexNormals();
  return geo;
}

/**
 * The polished dark navy-black marble arena floor, inlaid gold rune circle,
 * blurred planar reflection integration, and distant raised arena rim.
 *
 * Kept strictly flat at y = 0 so raycasting, decals, fissures, and all 10 shots
 * intersect cleanly without z-fighting.
 */
export class Ground {
  /**
   * @param {import('./Environment.js').Environment} environment
   * @param {import('./RuneCircle.js').RuneCircle} [runes]
   * @param {import('./PlanarReflection.js').PlanarReflection} [reflection]
   */
  constructor(environment, runes = null, reflection = null) {
    this.environment = environment;
    this.runes = runes;
    this.reflection = reflection;

    this._fallbackTex = makeBlackTexture();
    this._identityMat = new Matrix4();

    this.textures = null;
    this._textured = false;

    const runeU = runes?.uniforms ?? null;
    const reflU = reflection?.uniforms ?? null;

    this.material = createStandardNodeOverlayMaterial(
      {
        name: 'GroundMarble',
        color: 0xffffff,
        roughness: settings.environment.floorRoughness,
        metalness: 0.06,
        envMapIntensity: 0.14,
        dithering: true
      },
      {
        uFloorColor: getColor(settings.environment.floorColor).clone(),
        uFloorTint: getColor(settings.environment.floorTint).clone(),
        uTexTint: settings.environment.floorTexTint,
        uSheen: settings.environment.floorSheen,
        uPool: settings.environment.floorPool,
        uTime: 0,
        uReflectionStrength: 1.12,
        uUseFloorTex: 0.0,

        uRuneMap: runeU ? runeU.uRuneMap.value : this._fallbackTex,
        uRuneGlowMap: runeU ? runeU.uRuneGlowMap.value : this._fallbackTex,
        uRuneCentre: new Vector2(),
        uRuneExtent: bindLiveUniform(runeU?.uRuneExtent, 5.9),
        uRuneBaseColor: bindLiveUniform(runeU?.uRuneBaseColor, getColor('#b89452').clone()),
        uRuneRestEmissive: bindLiveUniform(runeU?.uRuneRestEmissive, 0.0),
        uRuneGlowColor: bindLiveUniform(runeU?.uRuneGlowColor, getColor('#ffaa33').clone()),
        uRuneGlowIntensity: bindLiveUniform(runeU?.uRuneGlowIntensity, 0.0),
        uRuneTintColor: bindLiveUniform(runeU?.uRuneTintColor, getColor('#ffffff').clone()),
        uRuneTintAmount: bindLiveUniform(runeU?.uRuneTintAmount, 0.0),

        uReflectionMap: reflU ? reflU.uReflectionMap : this._fallbackTex,
        uReflectionMatrix: reflU ? reflU.uReflectionMatrix : this._identityMat
      },
      (u) => {
        const groundWorldPos = modelWorldMatrix.mul(vec4(positionLocal, 1.0));
        const vGroundWorld = varying(groundWorldPos.xyz, 'vGroundWorld');
        const vReflCoord = varying(u.uReflectionMatrix.mul(groundWorldPos), 'vReflCoord');

        const wp = vGroundWorld;
        const dist = length(wp.xz).toVar();

        // ---- 1. Large polished marble slabs (3.2 m grid) ----
        const tileCoord = wp.xz.div(3.2).add(vec2(0.5, 0.5));
        const slabId = floor(tileCoord);
        const slabUv = fract(tileCoord).toVar();
        const slabHash = hash11(dot(slabId, vec2(127.1, 311.7))).toVar();

        // Crisp recessed slab seam grooves (~2.8 cm)
        const edgeDist = min(slabUv, vec2(1.0).sub(slabUv));
        const minEdge = min(edgeDist.x, edgeDist.y).toVar();
        const gSeamMask = float(1.0).sub(smoothstep(0.0025, 0.0095, minEdge)).toVar();
        const bevelLip = smoothstep(0.006, 0.012, minEdge).mul(
          float(1.0).sub(smoothstep(0.012, 0.022, minEdge))
        );

        // ---- 2. Fine wispy marble veins (broken per slab, subtle like polished obsidian marble) ----
        const mp = wp.xz
          .mul(0.36)
          .add(vec2(slabHash.mul(19.7), fract(slabHash.mul(13.37)).mul(23.1)))
          .toVar();
        const w1 = fbm3(vec3(mp.mul(0.72), 1.3)).toVar();
        const w2 = fbm3(vec3(mp.mul(1.65).add(w1.mul(0.95)), 4.7)).toVar();
        const nMain = abs(snoise3(vec3(mp.mul(1.15).add(vec2(w1, w2).mul(1.05)), 2.1)));
        const veinMajor = safePow(float(1.0).sub(smoothstep(0.0, 0.085, nMain)), 3.4);

        const nFine = abs(snoise3(vec3(mp.mul(3.1).add(vec2(w2, w1.negate()).mul(1.15)), 7.9)));
        const veinFine = safePow(float(1.0).sub(smoothstep(0.0, 0.065, nFine)), 3.8).mul(0.45);

        // Broad cloudy mineral variation inside the dark navy marble
        const cloud = fbm3(vec3(mp.mul(0.48), 5.2)).mul(0.5).add(0.5);
        const gVeinMask = clamp(veinMajor.add(veinFine), 0.0, 1.0).toVar();
        const gMarblePerturb = vec2(w1, w2)
          .add(slabUv.sub(0.5).mul(gSeamMask).mul(2.2))
          .toVar();

        // Optional textured stone mode vs default procedural obsidian marble
        const tl = max(1e-4, dot(u.uFloorTint, vec3(0.299, 0.587, 0.114)));
        const gradedTex = materialColor.rgb.mul(u.uFloorTint.div(tl));
        const texRgb = mix(materialColor.rgb, gradedTex, clamp(u.uTexTint, 0.0, 1.0));

        // Deep polished obsidian navy-black marble (#050812 .. #0d1526)
        const base0 = mix(u.uFloorColor, u.uFloorTint, smoothstep(0.28, 0.86, cloud).mul(0.48));
        // Subtle per-slab tonal variation so huge slabs read cleanly
        const base1 = base0.mul(mix(0.91, 1.09, slabHash));
        // Delicate pale blue-grey hairline marble veins
        const veinColor = u.uFloorTint.mul(2.5).add(vec3(0.042, 0.062, 0.098));
        const base2 = mix(base1, veinColor, gVeinMask.mul(0.32));
        // Recessed dark seams + subtle edge catch
        const base3 = base2
          .mul(mix(1.0, 0.30, gSeamMask))
          .add(vec3(0.010, 0.017, 0.030).mul(bevelLip));
        // Subtle dark circular architectural groove near the outer rim
        const outerGroove = float(1.0).sub(smoothstep(0.0, 0.09, abs(dist.sub(14.35))));
        const procRgb = materialColor.rgb.mul(base3.mul(mix(1.0, 0.45, outerGroove)));

        // Darken smoothly toward the raised outer stone rim so the arena merges into the night horizon
        // (WGSL requires edge0 < edge1 in smoothstep, so smoothstep(15.6, 5.5, d) == 1 - smoothstep(5.5, 15.6, d))
        const pool = mix(1.0, float(1.0).sub(smoothstep(5.5, 15.6, dist)), clamp(u.uPool, 0.0, 1.0));
        const marbleRgb = select(u.uUseFloorTex.greaterThan(0.5), texRgb, procRgb).mul(
          mix(0.22, 1.0, pool)
        );

        // ---- 3. Inlaid gold rune circle decal (centred at origin, R = 5 m) ----
        // Sample unconditionally for WGSL uniform control flow (preserving mipmaps & anisotropy),
        // then gate by the exact [0, 1]^2 bounds mask.
        const runeUv = vec2(
          safeDiv(wp.x.sub(u.uRuneCentre.x), u.uRuneExtent).mul(0.5).add(0.5),
          float(0.5).sub(safeDiv(wp.z.sub(u.uRuneCentre.y), u.uRuneExtent).mul(0.5))
        );
        const inRuneBounds = runeUv.x
          .greaterThan(0.0)
          .and(runeUv.x.lessThan(1.0))
          .and(runeUv.y.greaterThan(0.0))
          .and(runeUv.y.lessThan(1.0));
        const inRuneF = select(inRuneBounds, float(1.0), float(0.0));

        const rTex = u.uRuneMap.sample(runeUv);
        const rGlowTex = u.uRuneGlowMap.sample(runeUv);
        const gRuneMask = rTex.a.mul(inRuneF).toVar();
        const gRuneGlowHalo = rGlowTex.a.mul(inRuneF).toVar();

        const goldCol = mix(u.uRuneBaseColor, u.uRuneTintColor, clamp(u.uRuneTintAmount, 0.0, 1.0));
        // Multiply by baked patina variation from canvas RGB
        const gRuneGold = goldCol.mul(mix(0.75, 1.22, rTex.r)).mul(inRuneF).toVar();
        const finalDiffuse = mix(marbleRgb, gRuneGold, gRuneMask.mul(0.94));

        // ---- 4. Roughness & Metalness ----
        const polish = smoothstep(
          0.25,
          0.82,
          fbm3(vGroundWorld.mul(0.14).add(3.0)).mul(0.5).add(0.5)
        );
        const r0 = materialRoughness.mul(mix(1.15, 0.72, polish.mul(clamp(u.uSheen, 0.0, 1.0))));
        // Veins are slightly rougher, seams are matte, gold runes are satin metallic
        const r1 = mix(r0, 0.42, gVeinMask.mul(0.35));
        const r2 = mix(r1, 0.72, gSeamMask);
        const gRoughness = mix(r2, 0.28, gRuneMask).toVar();

        const metalnessNode = mix(materialMetalness, 0.82, gRuneMask);

        // ---- 5. Rune Emissive + Blurred Planar Reflection (added pre-fog, matching WebGL outgoingLight) ----
        const frontBoost = mix(0.80, 1.26, smoothstep(-5.0, 5.0, vGroundWorld.z));
        const restGlow = gRuneGold
          .mul(u.uRuneRestEmissive)
          .mul(frontBoost)
          .mul(gRuneMask.add(gRuneGlowHalo.mul(0.14)));
        const spellGlow = u.uRuneGlowColor
          .mul(u.uRuneGlowIntensity)
          .mul(gRuneMask.mul(1.15).add(gRuneGlowHalo.mul(0.42)));
        const runeActive = gRuneMask.greaterThan(0.001).or(gRuneGlowHalo.greaterThan(0.001));
        const runeEmissive = select(runeActive, restGlow.add(spellGlow), vec3(0.0));

        // Blurred planar reflection of candles, sky, dummies, and bright spell VFX
        const reflUvRaw = vReflCoord.xy.div(max(vReflCoord.w, 1e-4)).add(gMarblePerturb.mul(0.0085));
        const reflUv = clamp(reflUvRaw, vec2(0.003), vec2(0.997));
        const reflCol = u.uReflectionMap.sample(reflUv).rgb;

        const viewDirW = safeNorm3(cameraPosition.sub(vGroundWorld));
        const ndv = clamp(viewDirW.y, 0.0, 1.0);
        const fresnel = mix(0.14, 0.68, safePow(float(1.0).sub(ndv), 2.8));
        const gloss = clamp(float(1.12).sub(gRoughness.mul(0.85)), 0.15, 1.0);
        const reflMask = float(1.0)
          .sub(gSeamMask.mul(0.85))
          .mul(float(1.0).sub(gRuneMask.mul(0.78)));
        // Fade reflection gently right at the outer arena edge
        const edgeFade = float(1.0).sub(smoothstep(13.8, 15.25, dist));

        // Keep dark sky reflections deep obsidian while preserving bright candle & VFX reflections
        const reflLuma = dot(reflCol, vec3(0.2126, 0.7152, 0.0722));
        const highlightWeight = mix(0.28, 1.65, smoothstep(0.028, 0.24, reflLuma));

        const reflContribution = reflCol
          .mul(fresnel)
          .mul(gloss)
          .mul(reflMask)
          .mul(edgeFade)
          .mul(u.uReflectionStrength)
          .mul(highlightWeight);

        return {
          colorNode: vec4(finalDiffuse, 1.0),
          roughnessNode: gRoughness,
          metalnessNode,
          emissiveNode: runeEmissive.add(reflContribution)
        };
      }
    );

    this.material.normalScale = new Vector2(
      settings.environment.floorNormalScale,
      settings.environment.floorNormalScale
    );
    this.uniforms = this.material.uniforms;

    this.mesh = new Mesh(new CircleGeometry(ARENA_RADIUS, 128), this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.name = 'Ground';
    this.mesh.layers.set(LAYER.WORLD);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();

    /* ---- Subtle raised dark stone arena rim ---- */
    this.rimMaterial = new MeshStandardNodeMaterial({
      name: 'ArenaRim',
      color: 0x060b16,
      roughness: 0.72,
      metalness: 0.08,
      envMapIntensity: 0.08
    });
    this.rimMesh = new Mesh(buildArenaRimGeometry(), this.rimMaterial);
    this.rimMesh.receiveShadow = true;
    this.rimMesh.castShadow = false;
    this.rimMesh.name = 'ArenaRim';
    this.rimMesh.layers.set(LAYER.WORLD);
    this.rimMesh.matrixAutoUpdate = false;
    this.rimMesh.updateMatrix();

    this.group = new Group();
    this.group.name = 'ArenaFloorGroup';
    this.group.add(this.mesh, this.rimMesh);
  }

  async loadTextures(assets) {
    try {
      const entries = await Promise.all(
        Object.entries(TEXTURE_URLS).map(async ([slot, url]) => [slot, await assets.loadTexture(url)])
      );

      const maxAniso = this.environment.renderer?.gl.getMaxAnisotropy?.() ?? 1;
      const textures = {};
      for (const [slot, texture] of entries) {
        texture.wrapS = RepeatWrapping;
        texture.wrapT = RepeatWrapping;
        texture.anisotropy = maxAniso;
        if (slot === 'map') texture.colorSpace = SRGBColorSpace;
        textures[slot] = texture;
      }

      this.textures = textures;
      this._applyTiling();
      this._setTextured(settings.environment.floorTexture);
    } catch {
      // Procedural marble is the default; ignore missing optional textures.
    }
  }

  _applyTiling() {
    if (!this.textures) return;
    const repeat = (ARENA_RADIUS * 2) / Math.max(0.1, settings.environment.floorTextureScale);
    if (repeat === this._repeat) return;
    this._repeat = repeat;
    for (const texture of Object.values(this.textures)) texture.repeat.set(repeat, repeat);
  }

  _setTextured(on) {
    if (!this.textures || on === this._textured) return;
    for (const slot of Object.keys(TEXTURE_URLS)) {
      this.material[slot] = on ? this.textures[slot] : null;
    }
    this.uniforms.uUseFloorTex.value = on ? 1.0 : 0.0;
    this.material.needsUpdate = true;
    this._textured = on;
  }

  update(elapsed) {
    const env = settings.environment;
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uFloorColor.value.copy(getColor(env.floorColor));
    this.uniforms.uFloorTint.value.copy(getColor(env.floorTint));
    this.uniforms.uTexTint.value = env.floorTexTint;
    this.uniforms.uSheen.value = env.floorSheen;
    this.uniforms.uPool.value = env.floorPool;
    this.material.roughness = env.floorRoughness;
    this.material.normalScale.set(env.floorNormalScale, env.floorNormalScale);

    if (this.textures) {
      this._applyTiling();
      this._setTextured(env.floorTexture);
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.rimMesh.geometry.dispose();
    this.rimMaterial.dispose();
    this._fallbackTex.dispose();
    if (this.textures) {
      for (const texture of Object.values(this.textures)) texture.dispose();
    }
  }
}
