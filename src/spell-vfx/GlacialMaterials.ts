/**
 * Ice floor and crystal shaders from HandCastAbilityThreeJS, adapted for Glacial Crown.
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { AddEquation, Color, CustomBlending, DoubleSide, OneFactor,
  OneMinusSrcAlphaFactor, ShaderMaterial, type IUniform } from 'three';
import { noiseGLSL } from './glslNoise';
import { frame, sharedUniforms } from './handcastFrame';
type IceLook = Record<string, IUniform>;

export const ICE_UNIFORMS_GLSL = /* glsl */ `
  uniform vec3  uColorDeep;
  uniform vec3  uColorIce;
  uniform vec3  uColorFrost;
  uniform vec3  uColorGlow;
  uniform sampler2D uEnvMap;
  uniform float uEnvStrength;
  uniform vec3  uSunColor;
  uniform float uSunSpec;
`;

/**
 * How ice is lit, shared by every raw shader here and by the body patch.
 *
 * No packing helpers, so it is safe inside a built-in material's fragment.
 */
export const ICE_GLSL = /* glsl */ `
  #define ICE_TAU 6.283185307179586

  vec2 iceEquirect(vec3 d) {
    float u = atan(d.z, d.x) * 0.15915494309 + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830988618 + 0.5;
    return vec2(u, v);
  }

  /* The stage probe, seen in the ice. */
  vec3 iceEnv(vec3 dir) {
    return texture2D(uEnvMap, iceEquirect(dir)).rgb * uEnvStrength;
  }

  /* Ice has an index of 1.31: almost nothing head-on, everything at a graze. */
  float iceFresnel(float NdotV, float power) {
    return 0.02 + 0.98 * pow(1.0 - NdotV, power);
  }

  /* One tight sun highlight. */
  vec3 iceSpecular(vec3 N, vec3 V, vec3 L, float shininess) {
    vec3 H = normalize(L + V);
    return uSunColor * pow(max(dot(N, H), 0.0), shininess) * uSunSpec;
  }

  /* Two-band frost: white where the air is trapped, clear elsewhere. */
  float iceFrostPatch(vec3 p, float scale, float seed) {
    return smoothstep(0.25, 0.72, fbm3(p * scale + seed) * 0.5 + 0.5);
  }

  /* F2 - F1 Voronoi in the plane: cells with a distance to their edges. */
  float iceVoronoiEdge(vec2 p, out float id) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    id = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash21(dot(n + g, vec2(7.13, 113.17)));
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          id = hash11(dot(n + g, vec2(31.7, 57.1)));
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    return sqrt(d2) - sqrt(d1);
  }
`;

/** The palette and the probe, shared by identity across one cast's materials. */
export function iceUniforms(): IceLook {
  return {
    uColorDeep: { value: new Color(0.05, 0.23, 0.37) },
    uColorIce: { value: new Color(0.49, 0.78, 0.93) },
    uColorFrost: { value: new Color(0.92, 0.97, 1.0) },
    uColorGlow: { value: new Color(0.56, 0.89, 1.0) },
    uEnvMap: frame.uEnvMap,
    uEnvStrength: { value: 1 },
    uSunColor: { value: new Color(1, 0.95, 0.85) },
    uSunSpec: { value: 1 }
  };
}

const PREMULTIPLIED = {
  transparent: true,
  depthWrite: false,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
  toneMapped: false
};

/* ------------------------------------------------------------------ */
/* 3 · the ground ice                                                  */
/* ------------------------------------------------------------------ */

const FLOOR_VERTEX = /* glsl */ `
  uniform float uOuter;
  varying vec2 vLocal;
  varying vec3 vWorld;
  void main() {
    // A unit disc laid flat: metres from the centre come off xz, never y.
    vLocal = position.xz * uOuter;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FLOOR_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uRadius;
  uniform float uOuter;
  uniform float uInner;
  uniform float uFront;
  uniform float uSeed;
  uniform float uOpacity;
  uniform float uFrost;
  uniform float uFrostScale;
  uniform float uCrackScale;
  uniform float uCrackWidth;
  uniform float uCrackGlow;
  uniform float uDepth;
  uniform float uSpokes;
  uniform float uFootGlow;
  uniform float uSparkle;
  uniform float uPulse;
  uniform float uFade;
  uniform float uGlowFade;
  uniform vec3  uLightDir;
  ${ICE_UNIFORMS_GLSL}
  varying vec2 vLocal;
  varying vec3 vWorld;
  ${noiseGLSL}
  ${ICE_GLSL}

  /* Radial cracks out of the centre: the sheet failed from the point in. */
  float spokes(vec2 local, float r, float R, float count, float width, float seed) {
    float a = atan(local.y, local.x) / ICE_TAU + 0.5;
    float k = a * count;
    float cell = floor(k);
    float f = fract(k);
    float centre = 0.5 + (hash11(cell + seed) - 0.5) * 0.45 + snoise(vec3(r * 1.7, cell * 3.1, seed)) * 0.1;
    float dist = abs(f - centre) * ICE_TAU / count * r;
    float w = width * (1.4 - 0.9 * clamp(r / R, 0.0, 1.0));
    float line = 1.0 - smoothstep(0.0, max(w, 1e-3), dist);
    float reach = R * (0.6 + 0.45 * hash11(cell * 7.7 + seed));
    return line * smoothstep(0.06 * R, 0.22 * R, r) * (1.0 - smoothstep(reach - 0.25, reach, r));
  }

  void main() {
    float r = length(vLocal);
    float R = uRadius;
    if (r > uFront || r < uInner - 0.16) discard;
    float innerEdge = smoothstep(uInner - 0.13, uInner + 0.10, r);
    vec2 dir = vLocal / max(r, 1e-4);
    vec3 V = normalize(cameraPosition - vWorld);

    /* ---- the sheet, its ragged rim, and the hoarfrost beyond it ---- */
    float rimNoise = snoise(vec3(dir * 2.6, uSeed)) * 0.1 * R;
    float sheet = 1.0 - smoothstep(R + rimNoise - 0.1, R + rimNoise + 0.1, r);
    float reach = (r - R) / max(uOuter - R, 0.05);
    float feather = fbm3(vec3(vLocal * uFrostScale, uSeed + 3.0)) * 0.5 + 0.5;
    feather = feather * 0.7 + (ridged(vec3(vLocal * uFrostScale * 2.3, uSeed), 3) - 0.4) * 0.5;
    float frost = smoothstep(0.1, 0.75, feather - reach * 1.15) * (1.0 - sheet) * (1.0 - smoothstep(0.8, 1.0, reach));

    /* ---- the surface ---- */
    vec3 N = normalize(vec3(
      snoise(vec3(vLocal * 5.0, uSeed)) * 0.05,
      1.0,
      snoise(vec3(vLocal * 5.0 + 7.0, uSeed)) * 0.05
    ));
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fres = iceFresnel(NdotV, 3.0);
    float frosted = iceFrostPatch(vec3(vLocal, 0.0), 2.0, uSeed);

    // Clear ice lets the deep colour through; frosted ice is a pale body.
    vec3 body = mix(uColorDeep, uColorIce, 0.3 + 0.7 * frosted);
    body = mix(body, uColorFrost, frosted * 0.55);
    float lambert = 0.55 + 0.45 * max(dot(N, uLightDir), 0.0);
    vec3 lit = body * lambert;
    vec3 refl = reflect(-V, N);
    lit += iceEnv(refl) * (0.12 + 0.7 * fres) * (1.0 - frosted * 0.5);
    lit += iceSpecular(N, V, uLightDir, 110.0) * (1.0 - frosted * 0.4);

    // Glitter: tiny facets in the frost catching the sun.
    vec3 Nj = normalize(N + vec3(hash21(floor(vLocal.x * 60.0) + floor(vLocal.y * 60.0) * 131.0) - 0.5, 0.0).xzy * 0.5);
    vec3 H = normalize(uLightDir + V);
    float twinkle = 0.5 + 0.5 * sin(uTime * 3.0 + hash11(floor(vLocal.x * 60.0) * 3.7 + floor(vLocal.y * 60.0)) * 40.0);
    lit += uSunColor * pow(max(dot(Nj, H), 0.0), 60.0) * twinkle * uSparkle * (0.3 + 0.7 * frosted) * uSunSpec;

    /* ---- what is under the surface: cracks at a depth ---- */
    // The sheet has thickness. A layer a little way down is seen through
    // the surface from where the camera is, so it shifts against the top
    // as the view moves - which is the whole read of a slab rather than a
    // decal.
    vec2 deepLocal = vLocal - V.xz * (uDepth / max(V.y, 0.2));
    float id;
    float edge = iceVoronoiEdge(deepLocal * uCrackScale + uSeed, id);
    float web = 1.0 - smoothstep(0.0, uCrackWidth * uCrackScale, edge);
    web *= 0.55 + 0.45 * id;
    float rays = spokes(deepLocal, length(deepLocal), R, uSpokes, uCrackWidth, uSeed);
    float ring = 1.0 - smoothstep(0.0, uCrackWidth * 1.3, abs(length(deepLocal) - R * (0.52 + snoise(vec3(dir * 3.0, uSeed + 9.0)) * 0.05)));
    ring *= smoothstep(0.3, 0.6, hash11(floor(atan(deepLocal.y, deepLocal.x) * 3.0) + uSeed));
    float crack = max(max(web * 0.8, rays), ring * 0.7) * sheet;
    crack *= smoothstep(0.0, 0.25 * R, r);

    // And deeper still, a haze of trapped air.
    vec2 deeper = vLocal - V.xz * (uDepth * 2.2 / max(V.y, 0.2));
    float haze = smoothstep(0.35, 0.9, fbm3(vec3(deeper * 1.4, uSeed + 5.0)) * 0.5 + 0.5) * sheet;
    lit = mix(lit, uColorFrost * 0.7, haze * 0.25);

    /* ---- the cold light in it ---- */
    float pulse = 1.0 + uPulse * sin(uTime * 1.6 + r * 1.5);
    vec3 glow = uColorGlow * crack * uCrackGlow * pulse * uGlowFade;
    // Where the wall stands.
    glow += uColorGlow * exp(-pow((r - R) / 0.09, 2.0)) * uFootGlow * uGlowFade;
    // The freeze front racing outward when it lands.
    float front = exp(-pow((uFront - r) / 0.22, 2.0)) * (1.0 - smoothstep(uOuter - 0.4, uOuter, uFront));
    glow += uColorFrost * front * 2.6;

    /* ---- alpha ---- */
    float alpha = clamp(sheet * uOpacity + frost * uFrost, 0.0, 1.0);
    alpha = max(alpha, front * 0.9) * uFade;
    glow *= uFade;
    if (alpha < 0.003 && dot(glow, glow) < 1e-6) discard;
    gl_FragColor = vec4((lit * alpha + glow) * innerEdge, alpha * innerEdge);
  }
`;

export function iceFloorUniforms(ice: IceLook): IceLook {
  return sharedUniforms({
    ...ice,
    uRadius: { value: 3 },
    uOuter: { value: 4 },
    uInner: { value: 0 },
    uFront: { value: 0 },
    uSeed: { value: Math.random() * 10 },
    uOpacity: { value: 0.85 },
    uFrost: { value: 0.75 },
    uFrostScale: { value: 1.6 },
    uCrackScale: { value: 1.1 },
    uCrackWidth: { value: 0.035 },
    uCrackGlow: { value: 1.6 },
    uDepth: { value: 0.12 },
    uSpokes: { value: 9 },
    uFootGlow: { value: 1.2 },
    uSparkle: { value: 1 },
    uPulse: { value: 0.25 },
    uFade: { value: 1 },
    uGlowFade: { value: 1 }
  });
}

export function createIceFloorMaterial(ice: IceLook): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: iceFloorUniforms(ice),
    vertexShader: FLOOR_VERTEX,
    fragmentShader: FLOOR_FRAGMENT,
    side: DoubleSide,
    depthTest: true,
    ...PREMULTIPLIED
  });
}

const CRYSTAL_VERTEX = /* glsl */ `
  attribute vec2 aData;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vLocalY;
  varying float vFade;
  varying float vSeed;
  void main() {
    #ifdef USE_INSTANCING
      mat4 m = modelMatrix * instanceMatrix;
    #else
      mat4 m = modelMatrix;
    #endif
    vec4 world = m * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(m) * normal);
    vLocalY = position.y;
    vFade = aData.x;
    vSeed = aData.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const CRYSTAL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uScreenKey;
  uniform float uInclusions;
  uniform float uRim;
  uniform float uFade;
  uniform vec3  uLightDir;
  ${ICE_UNIFORMS_GLSL}
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vLocalY;
  varying float vFade;
  varying float vSeed;
  ${noiseGLSL}
  ${ICE_GLSL}

  void main() {
    if (vFade < 0.002) discard;
    vec3 N = normalize(vNormal);
    vec3 V = normalize(cameraPosition - vWorld);
    if (dot(N, V) < 0.0) N = -N;

    // The key is blended toward the camera: a prism lit only by the overhead
    // sun lands its visible facets on one value and reads as a cut-out. A
    // key that sits upper-left of the view guarantees a lit face and a
    // shadow face on every crystal from every angle.
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 screenKey = normalize(-camRight * 0.6 + camUp * 0.75 + V * 0.35);
    vec3 L = normalize(mix(uLightDir, screenKey, uScreenKey));

    float NdotL = dot(N, L);
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float lambert = 0.5 + 0.5 * NdotL;
    float fres = iceFresnel(NdotV, 3.0);

    // Inclusions: frost trapped a little way inside, sampled along the view
    // so it sits behind the facet rather than on it.
    float incl = fbm3((vWorld - V * 0.04) * uInclusions + vSeed * 3.0) * 0.5 + 0.5;
    float frosted = smoothstep(0.3, 0.75, incl);

    vec3 body = mix(uColorDeep, uColorIce, 0.35 + 0.65 * lambert);
    body = mix(body, uColorFrost, frosted * 0.5);
    vec3 lit = body * lambert;
    // Light through the thin tip.
    float tip = smoothstep(0.25, 1.0, vLocalY);
    float through = pow(clamp(-NdotL * 0.5 + 0.5, 0.0, 1.0), 2.0) * tip;
    lit += uColorGlow * through * 0.5;
    vec3 refl = reflect(-V, N);
    lit += iceEnv(refl) * (0.2 + 0.8 * fres) * (1.0 - frosted * 0.5);
    lit += iceSpecular(N, V, L, 90.0);

    // A glint that twinkles per facet as the crystal turns.
    vec3 H = normalize(L + V);
    float tw = snoise(N * 5.0 + vec3(vSeed * 10.0, uTime * 1.3, -uTime * 0.7));
    vec3 glow = uSunColor * smoothstep(0.7, 0.95, tw) * pow(max(dot(N, H), 0.0), 6.0) * 1.2;
    glow += uColorGlow * fres * uRim;

    float alpha = (0.72 + 0.28 * frosted) * vFade * uOpacity * uFade;
    gl_FragColor = vec4(lit * alpha + glow * vFade * uFade, alpha);
  }
`;

export function iceCrystalUniforms(ice: IceLook): IceLook {
  return sharedUniforms({
    ...ice,
    uOpacity: { value: 0.9 },
    uScreenKey: { value: 0.55 },
    uInclusions: { value: 5 },
    uRim: { value: 0.8 },
    uFade: { value: 1 }
  });
}

export function createIceCrystalMaterial(ice: IceLook): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: iceCrystalUniforms(ice),
    vertexShader: CRYSTAL_VERTEX,
    fragmentShader: CRYSTAL_FRAGMENT,
    side: DoubleSide,
    ...PREMULTIPLIED,
    // Near-opaque solids: they sort against each other through the depth
    // buffer rather than by draw order.
    depthWrite: true,
    depthTest: true
  });
}

