/**
 * Frozen settings snapshot for vendored LinearAbiltyCastingThreeJS abilities.
 *
 * Values transcribed verbatim from that repo's `src/config/settings.js`
 * (global block is byte-identical to the HandCast one — see
 * `./handcastSettings.ts` GLOBAL). The original is a live editor
 * model; here the values are constants.
 *
 * Per-skill overrides (travel range, damage cadence) live in the drivers.
 */

export const GLOBAL = {
  timeScale: 1.0,
  speed: 1.0,
  lifetime: 1.0,
  glow: 1.0,
  shaderIntensity: 1.0,
  noiseStrength: 1.0,
  noiseFrequency: 1.0,
  noiseSpeed: 1.0,
  turbulence: 1.0,
  randomness: 1.0,
  particleCount: 1.0,
  particleLifetime: 1.0,
  particleSpeed: 1.0,
  particleSize: 1.0,
  emissionRate: 1.0,
  lightIntensity: 1.0,
  lightRadius: 1.0,
  distortion: 1.0,
  fresnel: 1.0,
  opacity: 1.0,
  animationSpeed: 1.0,
  cameraShake: 1.0,
  explosionIntensity: 1.0,
};

/** Thunder (storm lance) block — verbatim. */
export const THUNDER = {
  /* --- the cast --- */
  range: 24.0,
  minRange: 2.0,
  speed: 105.0,
  lifetime: 0.45,
  fadeTime: 0.5,
  cooldown: 0.5,
  castAnim: 'cast2',

  /* --- where the bolt leaves the caster --- */
  handHeight: 1.28,
  handForward: 0.55,
  handSide: 0.16,
  endHeight: 0.35,
  sag: 0.22,

  /* --- the bundle of filaments --- */
  strands: 9,
  spread: 0.75,
  spreadNear: 0.05,
  spreadCurve: 1.6,
  twist: 0.45,
  twistSpeed: 0.8,
  branchDim: 0.72,

  /* --- the shape of one filament --- */
  jitter: 0.34,
  jitterScale: 0.85,
  octaves: 4,
  jitterFalloff: 0.55,
  crawl: 3.2,
  pinch: 0.14,
  converge: 0.8,

  /* --- the ribbon --- */
  width: 0.025,
  widthTip: 0.43,
  widthCurve: 1.09,
  coreWidth: 1.31,
  coreSharp: 4.95,
  glowWidth: 5.7,
  glowFalloff: 2.4,
  glowOpacity: 0.49,
  softFade: 0.78,

  /* --- flicker & restrike --- */
  restrike: 24,
  flicker: 0.3,
  flickerSpeed: 34,
  strandFlash: 0.5,
  tipGlow: 2.0,
  tipLength: 0.08,

  /* --- colour --- */
  colorCore: '#ffffff',
  colorInner: '#c9ecff',
  colorOuter: '#3aa0ff',
  colorHalo: '#0b3fc8',
  glow: 2.3,
  opacity: 1.0,

  /* --- what the ground does --- */
  arcRate: 0.9,
  arcRadius: 1.5,
  arcLife: 0.6,
  arcIntensity: 1.0,
  arcBranches: 0.6,
  scorchRadius: 0.5,
  scorchLife: 6.5,
  scorchIntensity: 0.45,
  colorArc: '#9fdcff',
  colorScorch: '#080b11',
  colorEmber: '#4aa8ff',
  shockRadius: 6.5,
  colorShockA: '#c9ecff',
  colorShockB: '#ffffff',

  /* --- sparks, motes, smoke and debris --- */
  sparkRate: 240,
  sparkSize: 0.16,
  sparkSpeed: 9.0,
  sparkLifetime: 0.5,
  sparkGravity: -12.0,
  sparkStretch: 0.18,
  colorSparkA: '#ffffff',
  colorSparkB: '#ffffff',
  colorSparkC: '#c9ecff',
  colorSparkD: '#1e5b95',
  moteRate: 90,
  moteSize: 0.05,
  moteSpeed: 1.5,
  moteLifetime: 1.6,
  moteRise: 1.0,
  moteTurbulence: 0.7,
  colorMoteA: '#ffffff',
  colorMoteB: '#c9ecff',
  colorMoteC: '#3aa0ff',
  colorMoteD: '#02195f',
  smokeRate: 50,
  smokeSize: 1.0,
  smokeSpeed: 1.1,
  smokeLifetime: 2.2,
  smokeOpacity: 0.06,
  smokeRise: 0.55,
  colorSmokeA: '#3d546e',
  colorSmokeB: '#33475e',
  colorSmokeC: '#33475e',
  colorSmokeD: '#1c2938',
  debrisRate: 24,
  debrisSize: 0.055,
  debrisSpeed: 5.0,
  debrisLifetime: 1.3,
  debrisGravity: -17.0,
  colorDebrisA: '#252c36',
  colorDebrisB: '#1c222a',
  colorDebrisC: '#1c222a',
  colorDebrisD: '#1c222a',

  /* --- dynamic light --- */
  lightIntensity: 26,
  lightRadius: 17,
  lightColor: '#63b8ff',
  lightFlicker: 0.4,
  lightFlickerSpeed: 26,

  /* --- the muzzle and the impact --- */
  muzzleSize: 0.55,
  muzzleIntensity: 1.9,
  castFlash: 0.1,
  colorMuzzleA: '#3aa0ff',
  colorMuzzleB: '#c9ecff',
  colorMuzzleC: '#ffffff',
  colorCastFlash: '#c9ecff',
  burstSize: 3.0,
  burstIntensity: 1.4,
  burstSparks: 170,
  burstDebris: 45,
  impactShake: 0.8,
  shakeDuration: 0.55,
  impactFlash: 0.28,
  rumble: 0.03,
  colorBurstA: '#3aa0ff',
  colorBurstB: '#c9ecff',
  colorBurstC: '#ffffff',
  colorFlash: '#c9ecff',
};
