import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu'
import {
  attribute, cameraPosition, float, materialColor, materialEmissive, materialRoughness, mix,
  normalWorld, positionLocal, positionWorld, reference, select, smoothstep, step, varying, vec3,
} from 'three/tsl'
import { snoise01 } from '../gen2-vol2-vfx/shaders/tsl/noise.js'

const surfaceTypes = { dragon, shark, gyroscope, tome, amethyst, chains }

export function cinematicSurface(source) {
  const surface = source.userData.sharedSurface
  const material = source.isMeshPhysicalMaterial
    ? new MeshPhysicalNodeMaterial().copy(source)
    : new MeshStandardNodeMaterial().copy(source)
  material.color = source.color
  material.emissive = source.emissive
  const get = (name, type = 'float') => {
    const entry = surface.uniforms[name]
    return reference('value', entry.value?.isColor ? 'color' : type, entry)
  }
  const color = name => get(name, 'vec3')
  surfaceTypes[surface.kind](material, get, color)
  return material
}

function rim(power) {
  const view = cameraPosition.sub(positionWorld).normalize()
  return float(1).sub(normalWorld.dot(view).abs().clamp()).pow(power)
}

function dragon(material, get, color) {
  const width = get('uRevealWidth')
  const grain = snoise01(positionWorld.mul(2.3).add(get('uTime').mul(0.4)))
  const distance = positionWorld.sub(color('uRevealPoint')).dot(color('uRevealNormal'))
  const cut = select(get('uRevealOn').greaterThan(0.5), distance.add(grain.sub(0.5).mul(width)), float(1000))
  const dissolve = get('uDissolve')
  const burn = snoise01(positionWorld.mul(1.7)).sub(dissolve)
  material.maskNode = cut.greaterThanEqual(0).and(burn.greaterThanEqual(0))
  const edge = float(1).sub(smoothstep(0, width, cut)).pow(2)
    .add(float(1).sub(smoothstep(0, 0.08, burn)).mul(step(0.0001, dissolve)))
  const mouth = positionWorld.sub(color('uMouth'))
  const throat = mouth.dot(mouth).negate().div(get('uThroatRadius').pow(2).max(0.0001)).exp()
  const height = positionWorld.y.sub(get('uFloorY')).max(0)
  const flicker = snoise01(vec3(positionWorld.xz.mul(0.4), get('uTime').mul(3))).mul(0.3).add(0.7)
  const under = color('uUnderColor').mul(get('uUnder')).mul(flicker).div(height.pow(2).mul(0.04).add(1))
  const facing = normalWorld.y.mul(-0.75).add(0.25).clamp()
  const membrane = normalWorld.y.abs().mul(0.65).add(0.35).mul(get('uMembrane')).mul(0.2)
  material.emissiveNode = materialEmissive.add(color('uRevealColor').mul(edge).mul(get('uRevealGlow')))
    .add(color('uThroatColor').mul(throat).mul(get('uThroat')).mul(get('uTime').mul(23).sin().mul(0.2).add(0.8)))
    .add(under.mul(facing.mul(2.4).mul(materialColor.rgb).add(facing.mul(0.06))))
    .add(under.mul(membrane).mul(vec3(1, 0.5, 0.3)))
    .add(color('uRimColor').mul(rim(get('uRimPower'))).mul(get('uRim')))
}

function shark(material, get, color) {
  const wet = get('uWet').mul(step(0, positionWorld.y))
  material.roughnessNode = mix(materialRoughness, materialRoughness.mul(0.3).add(0.04), wet)
  const depth = positionWorld.y.negate().max(0)
  const fog = float(1).sub(depth.mul(get('uFogDensity')).negate().exp())
  const water = mix(color('uColorShallow'), color('uColorDeep'), depth.mul(0.3).clamp())
  const p = positionWorld.xz
  const wave = snoise01(vec3(p.mul(1.7), get('uTime').mul(0.6)))
    .add(snoise01(vec3(p.mul(2.5).add(11), get('uTime').mul(-0.5))))
  const caustic = float(1).sub(wave.sub(1).abs().mul(1.8)).clamp().pow(6)
    .mul(depth.mul(-0.7).exp()).mul(get('uCaustic')).mul(step(0.001, depth))
  material.colorNode = mix(materialColor.rgb.mul(caustic.mul(2).add(1)), water, fog)
  material.emissiveNode = materialEmissive.add(color('uColorRim').mul(rim(get('uRimPower'))).mul(get('uRim')))
}

function gyroscope(material, get, color) {
  const p = positionWorld
  const width = get('uRevealWidth')
  const noise = snoise01(p.mul(7)).mul(0.65).add(snoise01(p.mul(19)).mul(0.35))
  const inside = get('uRevealR').sub(p.sub(color('uGyroCore')).length()).sub(noise.sub(0.5).mul(width).mul(2))
  material.maskNode = inside.greaterThanEqual(0)
  const edge = float(1).sub(smoothstep(0, width, inside))
  material.emissiveNode = materialEmissive.mul(get('uEmissiveBoost')).add(color('uRevealColor').mul(edge).mul(get('uRevealGlow')))
    .add(color('uRimColor').mul(rim(get('uRimPower'))).mul(get('uRimStrength').add(get('uCharge').mul(1.5))))
}

function tome(material, get, color) {
  const p = positionLocal
  const width = get('uEdgeWidth')
  const noise = snoise01(p.mul(9)).mul(0.6).add(snoise01(p.mul(23)).mul(0.4))
  const height = p.y.mul(1.4).add(0.5).clamp()
  const inside = get('uMaterialise').mul(width.mul(2).add(1)).sub(width).sub(mix(noise, height, 0.3))
  material.maskNode = inside.greaterThanEqual(0)
  const edge = float(1).sub(smoothstep(0, width, inside))
  material.emissiveNode = materialEmissive.mul(get('uEmissiveBoost')).add(color('uEdgeColor').mul(edge).mul(get('uEdgeGlow')))
    .add(color('uRimColor').mul(rim(3)).mul(get('uRimStrength')))
}

function amethyst(material, get, color) {
  const facet = varying(attribute('aCrystal', 'vec3'))
  const seed = get('uSeed')
  const cloud = facet.x.mul(get('uCloud')).clamp()
  const p = positionLocal.mul(3).add(seed.mul(13.7))
  const mottle = snoise01(p.mul(1.7))
  const blotch = smoothstep(0.15, 0.65, snoise01(p.mul(2.4).add(4)).sub(cloud.mul(0.35)))
  const body = mix(color('uColorDeep'), color('uColorMid'), smoothstep(0.1, 0.7, cloud.mul(0.6).add(facet.z.mul(0.5))))
  const pale = smoothstep(0.62, 0.95, cloud.mul(0.55).add(mottle.mul(0.45)).add(facet.z.mul(0.12))).mul(0.85)
  const charge = get('uCharge')
  material.colorNode = mix(mix(body, color('uColorDeep').mul(0.6), blotch.mul(0.7)), color('uColorPale'), pale)
    .mul(facet.y.mul(0.6).add(0.62)).mul(float(1).sub(charge.clamp().mul(0.2)))
  material.roughnessNode = mix(0.08, 0.42, smoothstep(0.3, 0.9, cloud.mul(0.7).add(mottle.mul(0.3))))
  const vein = float(1).sub(snoise01(p.mul(0.55).add(vec3(0, seed, 0))).sub(0.5).abs().mul(2)).max(0).pow(28)
    .mul(smoothstep(0.35, 0.8, cloud.mul(0.6).add(mottle.mul(0.5))))
  material.emissiveNode = color('uColorGlow').mul(get('uInner').add(charge.mul(0.9)).add(rim(3).mul(get('uRim'))))
    .add(color('uColorVein').mul(vein).mul(get('uVeins')).mul(charge.mul(0.7).add(0.15)))
    .add(vec3(get('uFlash').mul(rim(3).add(0.6)))).mul(get('uGlobalGlow'))
}

function chains(material, get, color) {
  const heat = varying(attribute('aGlow', 'float')).max(0)
  const seed = varying(attribute('aSeed', 'float'))
  const side = varying(attribute('aSide', 'float'))
  const hot = smoothstep(0.5, 2.2, heat)
  const ramp = mix(mix(color('uColorDeep'), color('uColorHeat'), smoothstep(0, 1, heat)),
    color('uColorCore'), smoothstep(1.3, 2.8, heat))
  const along = positionLocal.y.mul(get('uRuneScale')).add(seed.mul(17))
  const hash = along.floor().mul(78.233).add(seed.mul(311.7)).sin().mul(43758.5453).fract()
  const stroke = step(0.38, hash).mul(float(1).sub(smoothstep(hash.mul(0.12).add(0.16),
    hash.mul(0.12).add(0.22), along.fract().sub(0.5).abs())))
  const rune = mix(smoothstep(0.25, 0.9, side).mul(stroke),
    step(0.9, side).mul(step(0.36, positionLocal.y)).mul(step(positionLocal.y, 0.9)), get('uHook'))
  const cracks = float(1).sub(snoise01(positionLocal.mul(get('uCrackScale')).add(seed.mul(7))).sub(0.5).abs().mul(2)).max(0).pow(9)
  const bearing = float(1).sub(smoothstep(-0.9, 0.1, side)).mul(smoothstep(0.25, 1.4, heat))
  material.colorNode = materialColor.rgb.mul(float(1).sub(hot.mul(0.55)))
  material.emissiveNode = mix(color('uColorRune'), ramp, smoothstep(0.6, 1.6, heat))
    .mul(rune).mul(get('uRuneGlow')).mul(heat.add(0.4))
    .add(ramp.mul(hot.mul(cracks.mul(1.4).add(0.15)).add(bearing.mul(0.7))).mul(get('uHeatGlow'))).mul(get('uGlobalGlow'))
}
