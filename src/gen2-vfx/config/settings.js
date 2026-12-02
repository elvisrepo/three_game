/**
 * settings.js — the single source of truth for every tweakable value in the sandbox.
 *
 * Nothing in the renderer owns state that lives here: shaders, particle systems,
 * lights and post processing all *read* these objects every frame. That is what
 * makes the real-time editor work without rebuilding anything — mutating a field
 * is immediately visible on screen, including while the clock is paused (`P`).
 *
 * Conventions
 *  - Colours are stored as `#rrggbb` strings so lil-gui can bind them directly.
 *    Use `utils/color.js#getColor()` to read them as a cached THREE.Color.
 *  - `global` holds multipliers that scale everything at once (1 = neutral).
 *  - Per-shot blocks are keyed by their id in `ELEMENTS` (`settings.<id>`).
 */

/**
 * The cast animations shipped alongside the rig, in `public/models/<id>.fbx`.
 *
 * Every ability block carries a `castAnim` naming one of these, so each spell
 * can throw the body differently; `CharacterController` loads all of them once
 * at boot and keeps only their clips.
 */
export const CAST_ANIMATIONS = ['cast1', 'cast2', 'cast3'];

export const settings = {
  /* ------------------------------------------------------------------ */
  /* Global multipliers                                                  */
  /* ------------------------------------------------------------------ */
  global: {
    timeScale: 1.0, // slow-mo / fast forward for the whole simulation
    speed: 1.0, // eruption travel speed multiplier
    lifetime: 1.0, // ability lifetime multiplier
    glow: 1.0, // emissive multiplier fed into bloom
    shaderIntensity: 1.0, // master strength of every procedural shader effect
    noiseStrength: 1.0,
    noiseFrequency: 1.0,
    noiseSpeed: 1.0,
    turbulence: 1.0,
    randomness: 1.0, // per-instance / per-particle jitter multiplier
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
    animationSpeed: 1.0, // character animation playback rate
    cameraShake: 1.0,
    explosionIntensity: 1.0,
    adaptiveResolution: true, // dynamically scale internal render resolution to hold targetFps
    targetFps: 55 // target frame rate for adaptive resolution scaling
  },

  /* ------------------------------------------------------------------ */
  /* The aim indicator — the ground arrow drawn while a line cast arms   */
  /* ------------------------------------------------------------------ */
  aim: {
    /* --- silhouette (metres) --- */
    shaftWidth: 0.42, // half-width of the shaft
    headLength: 2.6, // length of the arrowhead
    headWidth: 1.35, // half-width at the base of the head
    round: 0.12, // corner rounding of the whole silhouette
    startOffset: 0.9, // gap between the caster and the tail of the arrow

    /* --- rendering --- */
    edge: 0.09, // outline thickness, metres
    edgeGlow: 2.6, // how hard the outline blooms
    softness: 0.06, // feather on the outer edge
    fill: 0.3, // opacity of the interior wash
    fillFalloff: 1.1, // how fast the wash fades from the axis to the edge
    opacity: 1.0,

    /* --- energy running up the shaft --- */
    stripes: 0.55, // chevrons per metre
    stripeSharp: 0.62, // 0 = soft gradient, 1 = hard bars
    stripeDepth: 0.55, // how much they modulate the fill
    scrollSpeed: 2.4, // metres/second they travel toward the tip
    pulse: 0.28, // brightness breathing
    pulseSpeed: 2.2,

    /* --- break-up --- */
    noise: 0.45, // how much noise eats into the fill
    noiseScale: 1.6, // features per metre
    noiseSpeed: 0.35,
    crystals: 0.55, // voronoi plates over the interior
    crystalScale: 2.4,

    /* --- furniture --- */
    baseRing: 0.62, // radius of the ring at the caster's feet, metres
    baseRingWidth: 0.06,
    tipGlyph: 0.9, // strength of the rosette at the impact point
    tipGlyphSize: 1.15, // radius of that rosette, metres
    tipSpin: 0.45, // revolutions/second
    rangeArc: 0.55, // brightness of the max-range cap
    reveal: 0.055, // seconds for the arrow to sweep out when armed

    /* --- colour --- */
    colorCore: '#ecfbff',
    colorEdge: '#3fb4ff',
    colorInvalid: '#ff6a5c', // shown when the target is inside `minRange`

    height: 0.035 // hover distance above the floor, metres
  },

  /* ------------------------------------------------------------------ */
  /* The far-cast indicator — the circle drawn at the target point       */
  /* ------------------------------------------------------------------ */
  zone: {
    /* --- the boundary (metres) --- */
    boundary: 0.34, // thickness of the band that *is* the footprint edge
    boundaryGlow: 1.8, // how hard it blooms
    boundaryBias: 0.35, // <0.5 grows the band inward, >0.5 outward
    liner: 0.05, // thin bright liner riding the inside of the band
    softness: 0.05, // feather on both lips

    /* --- the interior --- */
    fill: 0.22, // opacity of the wash inside the circle
    fillFalloff: 1.5, // >1 keeps the middle clear and crowds it to the rim
    rings: 2.0, // concentric contour rings across the radius
    ringWidth: 0.05,
    ringSpeed: 0.35, // how fast they travel outward, radii/second
    crawl: 0.75, // filaments crawling over the interior
    crawlScale: 1.3, // filaments per metre
    crawlSpeed: 0.45,
    noise: 0.4, // break-up eating into the wash
    noiseScale: 1.2,

    /* --- furniture --- */
    ticks: 24, // marks stepping around the boundary
    tickLength: 0.42, // how far they reach in, metres
    tickWidth: 0.2, // duty cycle, 0..1
    tickSpin: 0.06, // revolutions/second
    sweep: 0.55, // radar sweep brightness
    sweepSpeed: 0.4, // revolutions/second
    core: 0.85, // the mark at the exact target point
    coreSize: 0.4, // its radius, metres
    crosshair: 0.5, // four arms pointing out of the core
    crosshairLength: 1.1,
    pulse: 0.22, // brightness breathing
    pulseSpeed: 2.0,

    /* --- the reach ring at the caster --- */
    reach: 0.7, // brightness of the max-range circle, 0 hides it
    reachWidth: 0.05, // its half-width, metres
    reachDashes: 64, // dashes around it (0 = solid)
    reachDashGap: 0.42, // fraction of each dash that is gap
    reachSpin: 0.03, // revolutions/second the dashes creep
    reachLead: 0.9, // how much brighter the arc nearest the cursor is
    reachSegments: 192, // tessellation of that circle

    /* --- rendering --- */
    opacity: 1.0,
    reveal: 0.07, // seconds the circle takes to snap out when armed
    snap: 1.18, // how far past its radius it overshoots on the way out
    height: 0.035, // hover distance above the floor, metres

    /* --- colour --- */
    colorCore: '#eaf7ff',
    colorEdge: '#7c6bff',
    colorInvalid: '#ff6a5c' // shown when the target is inside `minRange`
  },

  /* ------------------------------------------------------------------ */
  /* Shared ground fissures — defaults used by FissureSystem             */
  /* ------------------------------------------------------------------ */
  fissures: {
    radius: 5.2, // how far the cracks reach, metres
    life: 6.5, // seconds before they close up
    arms: 6, // main cracks radiating from the impact
    wander: 1.6, // how hard an arm veers, radians per unit walked
    branches: 0.75, // fraction of the generated branches kept, 0..1
    branchLength: 0.85, // how far along a branch runs before its point, 0..1
    width: 0.14, // width of the open seam, metres
    heat: 1.5, // core temperature
    pulse: 1.0, // speed of the heat waves travelling along them
    growth: 9.0, // how fast the cracks race outward, metres/second
    rockSize: 0.3, // basalt heaved up along the lips, metres
    colorSeam: '#0d0907',
    colorEdge: '#ff3d10',
    colorCrack: '#ff6a12',
    colorHot: '#fff3d0',
    colorChar: '#17130f'
  },

  /* ------------------------------------------------------------------ */
  /* Character                                                           */
  /* ------------------------------------------------------------------ */
  character: {
    castBlendIn: 0.12, // seconds to cross-fade from the idle into the cast
    castBlendOut: 0.3, // seconds to fall back to the idle once it finishes
    turnToAim: true, // face the arrow while aiming
    turnRate: 0.0002, // fraction of the heading gap left after 1s (lower = snappier)
    castLean: 0.34, // radians the torso pitches forward on release
    castRecoil: 0.16, // metres the body is shoved back
    castSettle: 2.6 // seconds⁻¹ the lunge decays at
  },

  /* ================================================================== */
  /* 10 Spell Shots — tunables added per shot as effects are built       */
  /* ================================================================== */
  prism: {
    cooldown: 0.5,
    castAnim: 'cast3',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    beamIntensity: 0.95,
    prismHeight: 2.15,
    prismScale: 0.96,
    fanIntensity: 1.18,
    fanSpread: 1.12,
    shardIntensity: 1.04,
    cathedralScale: 1.0,
    cathedralGlow: 0.98,
    stainedGlassIntensity: 1.08,
    roseWindowIntensity: 1.04,
    causticRadius: 8.6,
    causticIntensity: 1.06,
    runeIntensity: 0.92,
    flareIntensity: 1.06,
    godRayIntensity: 1.08,
    shatterSpeed: 1.0,
    dustIntensity: 1.04,
    lightIntensity: 0.28,
    colorBeam: '#f2fbff',
    colorCyan: '#60f0ff',
    colorViolet: '#9e5cff',
    colorPink: '#ff7ee6',
    colorTeal: '#28e8c0',
    colorGold: '#ffd36b'
  },
  mercury: {
    cooldown: 0.5,
    castAnim: 'cast2',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    poolRadius: 4.72,
    poolThickness: 0.095,
    neckHeight: 4.25,
    neckThickness: 1.05,
    splashScale: 1.05,
    dropletScale: 1.0,
    rippleStrength: 1.08,
    chromeBrightness: 1.05,
    goldReflection: 1.15,
    lightIntensity: 0.9,
    colorTint: '#bed8f0',
    colorShadow: '#070f20',
    colorGold: '#f0b248'
  },
  solar: {
    cooldown: 0.5,
    castAnim: 'cast1',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    lotusScale: 1.38,
    petalIntensity: 0.88,
    petalCellScale: 1.0,
    sunRadius: 0.84,
    sunHeight: 2.22,
    sunIntensity: 0.98,
    coronaIntensity: 1.04,
    prominenceIntensity: 0.96,
    flareIntensity: 0.98,
    shockwaveRadius: 16.4,
    shockwaveIntensity: 0.94,
    scorchIntensity: 1.0,
    crackIntensity: 1.04,
    emberIntensity: 1.12,
    runeIntensity: 0.68,
    lightIntensity: 0.40,
    colorCore: '#fff2a6',
    colorGold: '#ff9c14',
    colorOrange: '#ff3e04',
    colorCrimson: '#520600',
    colorProminence: '#ff1278',
    colorAsh: '#070303'
  },
  chrono: {
    cooldown: 0.5,
    castAnim: 'cast2',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    dialScale: 1.0,
    dialIntensity: 0.92,
    gearRingScale: 1.0,
    floorPulseIntensity: 0.96,
    freezeStreakIntensity: 0.52,
    freezeDesatAmount: 0.15,
    hexLiftScale: 1.15,
    hexGoldEdge: 0.95,
    dummyLiftHeight: 0.92,
    afterimageOpacity: 0.95,
    flareIntensity: 1.0,
    hourglassScale: 1.0,
    hourglassIntensity: 0.95,
    sandIntensity: 1.0,
    lightIntensity: 0.85,
    colorGold: '#de982c',
    colorGoldBright: '#ffe6a3',
    colorCyan: '#00dfff',
    colorCyanHot: '#98faff'
  },
  aurora: {
    cooldown: 0.5,
    castAnim: 'cast3',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    portalRadius: 2.74,
    portalIntensity: 1.0,
    rimFlameIntensity: 1.02,
    runeIntensity: 0.90,
    whaleScale: 0.96,
    whaleIntensity: 0.96,
    whaleMagenta: 0.90,
    splashIntensity: 0.96,
    ribbonIntensity: 0.88,
    impactShardIntensity: 0.92,
    floorBurstIntensity: 0.88,
    curtainIntensity: 1.18,
    curtainWaveSpeed: 1.0,
    motesIntensity: 1.18,
    lightIntensity: 0.48,
    colorDeep: '#01040f',
    colorNebula: '#1448b8',
    colorTeal: '#14d8b4',
    colorMint: '#76f8d8',
    colorMagenta: '#cf38ff',
    colorGold: '#f5a838'
  },
  djinn: {
    cooldown: 0.5,
    castAnim: 'cast1',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    djinnScale: 1.0,
    funnelHeight: 1.0,
    funnelIntensity: 1.0,
    goldRibbonIntensity: 1.0,
    bodyRimIntensity: 1.0,
    bodyCrackIntensity: 1.0,
    eyeIntensity: 1.0,
    impactIntensity: 1.0,
    shockwaveRadius: 1.0,
    fissureRadius: 1.0,
    dustIntensity: 1.0,
    debrisScale: 1.0,
    sparkIntensity: 1.0,
    lightIntensity: 1.0,
    colorSandDark: '#1b1511',
    colorSandMid: '#5a4d42',
    colorSandLit: '#9a8b7a',
    colorGold: '#f5b23a',
    colorGoldHot: '#fff3c4',
    colorAmber: '#d97a1a',
    colorDust: '#786858'
  },
  cryo: {
    cooldown: 0.5,
    castAnim: 'cast3',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    seedStartHeight: 2.70,
    seedScale: 1.08,
    dendriteRadius: 6.45,
    dendriteIntensity: 0.76,
    spikeScale: 1.0,
    spikeIntensity: 0.72,
    domeRadius: 4.05,
    domeOpacity: 1.0,
    coreScale: 1.08,
    shatterIntensity: 0.72,
    shardSpeed: 1.0,
    snowOpacity: 0.88,
    glowIntensity: 0.78,
    lightIntensity: 0.45,
    colorCore: '#e6fbff',
    colorIce: '#3cbef8',
    colorDeep: '#0a4a82'
  },
  spore: {
    cooldown: 0.5,
    castAnim: 'cast2',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    capScale: 1.0,
    capIntensity: 0.92,
    veinIntensity: 1.05,
    rootRadius: 1.0,
    rootIntensity: 0.96,
    fiddleheadScale: 1.0,
    cloudScale: 1.08,
    cloudIntensity: 0.96,
    burstIntensity: 1.04,
    haloIntensity: 1.12,
    wispScale: 1.0,
    wispIntensity: 0.94,
    lightIntensity: 0.88,
    colorCyan: '#2ae8ff',
    colorTeal: '#072e48',
    colorMagenta: '#ff42ca',
    colorViolet: '#9238ff',
    colorPinkCloud: '#ea72ff',
    colorCyanCloud: '#48eeff',
    colorLimeCloud: '#9ef298',
    colorWispCore: '#dcffc8',
    colorWispLime: '#56f57c',
    colorHusk: '#190d2e'
  },
  orbital: {
    cooldown: 0.5,
    castAnim: 'cast1',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    laserIntensity: 1.0,
    targetRingScale: 1.0,
    skyFlashHeight: 4.44,
    skyFlashIntensity: 1.0,
    beamRadius: 1.0,
    beamIntensity: 1.0,
    lightningIntensity: 1.0,
    shockwaveRadius: 1.0,
    shockwaveIntensity: 1.0,
    craterRadius: 1.0,
    craterHeat: 1.0,
    mushroomScale: 1.0,
    mushroomFireIntensity: 1.0,
    mushroomResScale: 0.5,
    sparkIntensity: 1.0,
    lightIntensity: 1.0,
    colorLaser: '#ff1208',
    colorBeamCore: '#eefaff',
    colorBeamCyan: '#28b8ff',
    colorBeamDeep: '#0848d8',
    colorMoltenHot: '#ffec9c',
    colorMoltenOrange: '#ff5e0a'
  },
  banshee: {
    cooldown: 0.5,
    castAnim: 'cast3',
    zoneRadius: 5,
    range: 14,
    minRange: 0,
    runeIntensity: 0.72,
    fireRadius: 2.52,
    fireScale: 1.24,
    fireIntensity: 1.0,
    wraithCount: 6,
    wraithScale: 1.14,
    wraithOpacity: 0.96,
    ribbonIntensity: 0.95,
    shockwaveRadius: 9.6,
    shockwaveIntensity: 0.60,
    distortionStrength: 0.65,
    columnIntensity: 1.0,
    spiritHeight: 2.52,
    spiritScale: 1.12,
    spiritIntensity: 1.0,
    emberIntensity: 0.95,
    lightIntensity: 0.72,
    colorFireCore: '#d4fffc',
    colorFireTeal: '#00edd4',
    colorFireDeep: '#004858',
    colorEmberBlue: '#1298ff',
    colorWraithCloth: '#5a7682',
    colorWraithRim: '#19e6c8',
    colorRibbonViolet: '#6618e0',
    colorRibbonDark: '#05010d',
    colorSpiritCore: '#e2fffc',
    colorSpiritRim: '#2af8e4'
  },

  /* ------------------------------------------------------------------ */
  /* Camera rig                                                          */
  /* ------------------------------------------------------------------ */
  camera: {
    distance: 11.5,
    minDistance: 3.5,
    maxDistance: 30,
    zoomSpeed: 1.0,
    zoomDamping: 0.002,
    minPolar: 0.35,
    maxPolar: 1.32,
    fov: 46,
    targetHeight: 1.35,
    damping: 0.06,
    autoFrame: 0.35, // how strongly the rig drifts toward an active cast
    // Fixed showcase preset (toggled with M): fronts world origin, FOV ~35°,
    // horizon ~30% from the top of a 16:9 frame, 5 m-radius circle ~55% width.
    showcaseFov: 31,
    showcasePosX: 0,
    showcasePosY: 4.95,
    showcasePosZ: 14.6,
    showcaseTargetY: 0.65
  },

  /* ------------------------------------------------------------------ */
  /* Environment & lighting                                              */
  /* ------------------------------------------------------------------ */
  environment: {
    sunIntensity: 1.10,
    sunColor: '#accbff',
    sunAzimuth: 3.55,
    sunElevation: 0.92,
    ambientIntensity: 0.14,
    ambientColor: '#48669c',
    hemiIntensity: 0.28,
    hemiSkyColor: '#6d94d4',
    hemiGroundColor: '#080e1c',
    rimIntensity: 0.82,
    rimColor: '#90baff',
    rimAzimuth: 1.28,
    rimElevation: 0.74,
    envIntensity: 0.12,
    backgroundColor: '#02050e',
    fogEnabled: true,
    fogColor: '#060c1a',
    fogNear: 20,
    fogFar: 95,
    shadowBias: -0.0008,
    shadowRadius: 2.4,
    floorColor: '#070e1d',
    floorTint: '#111e36',
    floorRoughness: 0.25,
    floorSheen: 0.50,
    floorPool: 0.38,
    floorTexture: false,
    floorTextureScale: 12.0,
    floorNormalScale: 0.85,
    floorTexTint: 0.4,
    dustAmount: 0.03,
    contactShadow: 0.55
  },

  /* ------------------------------------------------------------------ */
  /* Post processing                                                     */
  /* ------------------------------------------------------------------ */
  post: {
    enabled: true,
    exposure: 1.04,
    bloomStrength: 0.42,
    bloomRadius: 0.55,
    bloomThreshold: 0.92,
    vignette: 0.24,
    chromaticAberration: 0.1,
    contrast: 1.04,
    saturation: 1.06,
    temperature: -0.005, // + warm / - cool
    lift: 0.002,
    gain: 1.0,
    grain: 0.016,
    distortion: 0.045,
    flashStrength: 1.0
  }
};

/**
 * How an ability is aimed when showcase mode is OFF.
 *
 * `LINE` arms a ground arrow; `ZONE` arms a far-cast targeting circle.
 * All 10 shots use `CastShape.ZONE`.
 */
export const CastShape = Object.freeze({
  LINE: 'line',
  ZONE: 'zone'
});

/**
 * Shot ids, in slot order (keys 1..9, 0).
 *
 * `AbilityManager`, the HUD, the aim controller and capture tooling all key off
 * this array.
 */
export const ELEMENTS = [
  'prism',
  'mercury',
  'solar',
  'chrono',
  'aurora',
  'djinn',
  'cryo',
  'spore',
  'orbital',
  'banshee'
];

/**
 * Registry metadata: how each shot is presented and aimed.
 *
 * `key` matches `InputManager` (`Digit1`..`Digit9`, `Digit0`).
 */
export const ELEMENT_META = {
  prism: {
    label: 'Prism Cathedral',
    accent: '#c49bff',
    key: '1',
    hint: 'Prism Cathedral',
    cast: CastShape.ZONE
  },
  mercury: {
    label: 'Mercury Hydra',
    accent: '#a6c2d8',
    key: '2',
    hint: 'Mercury Hydra',
    cast: CastShape.ZONE
  },
  solar: {
    label: 'Solar Lotus',
    accent: '#ff7a29',
    key: '3',
    hint: 'Solar Lotus',
    cast: CastShape.ZONE
  },
  chrono: {
    label: 'Chrono Fracture',
    accent: '#e4be64',
    key: '4',
    hint: 'Chrono Fracture',
    cast: CastShape.ZONE
  },
  aurora: {
    label: 'Aurora Leviathan',
    accent: '#45f0a8',
    key: '5',
    hint: 'Aurora Leviathan',
    cast: CastShape.ZONE
  },
  djinn: {
    label: 'Sand Djinn',
    accent: '#d9922b',
    key: '6',
    hint: 'Sand Djinn',
    cast: CastShape.ZONE
  },
  cryo: {
    label: 'Cryo Dendrite Nova',
    accent: '#6be3ff',
    key: '7',
    hint: 'Cryo Dendrite Nova',
    cast: CastShape.ZONE
  },
  spore: {
    label: 'Abyssal Spore Bloom',
    accent: '#df4fff',
    key: '8',
    hint: 'Abyssal Spore Bloom',
    cast: CastShape.ZONE
  },
  orbital: {
    label: 'Orbital Lance',
    accent: '#3d8cff',
    key: '9',
    hint: 'Orbital Lance',
    cast: CastShape.ZONE
  },
  banshee: {
    label: 'Banshee Requiem',
    accent: '#28e6b8',
    key: '0',
    hint: 'Banshee Requiem',
    cast: CastShape.ZONE
  }
};

/** How the given ability is aimed. Line unless its metadata says otherwise. */
export function castShapeOf(element) {
  return ELEMENT_META[element]?.cast ?? CastShape.LINE;
}

/** The footprint a far cast will cover, metres. 0 for a line cast. */
export function zoneRadiusOf(element) {
  return castShapeOf(element) === CastShape.ZONE ? (settings[element]?.zoneRadius ?? 0) : 0;
}

/** Immutable snapshot used by "Reset to defaults" and the preset system. */
export const DEFAULT_SETTINGS = structuredClone(settings);

/**
 * Deep-merge a plain object into `settings` in place.
 * Existing object identity is preserved so every live binding keeps working.
 */
export function applySettings(patch, target = settings) {
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (target[key] && typeof target[key] === 'object') applySettings(value, target[key]);
    } else if (key in target) {
      target[key] = value;
    }
  }
  return target;
}

/** Restore every value to the shipped defaults (in place). */
export function resetSettings() {
  applySettings(structuredClone(DEFAULT_SETTINGS));
}

/** Serialisable clone of the current state. */
export function snapshotSettings() {
  return structuredClone(settings);
}
