// TSL adaptation of the MIT-licensed ice shaders in ../spell-vfx/GlacialMaterials.ts.
import {
  AddEquation, CustomBlending, DoubleSide, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor,
} from 'three/webgpu'
import {
  Discard, Fn, If, Loop, atan, attribute, cameraPosition, cameraWorldMatrix, dot, float, mix,
  normalWorld, positionGeometry, positionWorld, reflect, select, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl'
import { abilities } from '../abilities'
import { GlacialCrown } from '../spell-vfx/GlacialCrown'
import { iceCrystalUniforms, iceFloorUniforms } from '../spell-vfx/GlacialMaterials'
import { fbm3, hash11, hash21, ridged, snoise3 } from './shaders/tsl/noise.js'

const tau = Math.PI * 2
const polarAngle = p => atan(p.y, p.x)
const fresnel = ndv => float(1).sub(ndv).pow(3).mul(0.98).add(0.02)
const square = x => x.mul(x)

function iceMaterial(name, values, time, depthWrite) {
  const material = new MeshBasicNodeMaterial({
    transparent: true, depthWrite, depthTest: true, side: DoubleSide, forceSinglePass: true,
    toneMapped: false, blending: CustomBlending, blendEquation: AddEquation,
    blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
  })
  material.name = name
  material.uniforms = { uTime: time }
  for (const [key, { value }] of Object.entries(values)) {
    if (typeof value === 'number' || value?.isColor || value?.isVector3) material.uniforms[key] = uniform(value)
  }
  return material
}

function iceReflection(probe, direction, strength) {
  const uv = vec2(atan(direction.z, direction.x).div(tau).add(0.5),
    direction.y.clamp(-1, 1).asin().div(Math.PI).add(0.5))
  return texture(probe, uv).level(0).rgb.mul(strength)
}

const radialCracks = Fn(([local, radius, count, width, seed]) => {
  const r = local.length().toVar()
  const k = polarAngle(local).div(tau).add(0.5).mul(count).toVar()
  const cell = k.floor().toVar()
  const centre = hash11(cell.add(seed)).sub(0.5).mul(0.45).add(0.5)
    .add(snoise3(vec3(r.mul(1.7), cell.mul(3.1), seed)).mul(0.1))
  const distance = k.fract().sub(centre).abs().mul(tau).div(count).mul(r)
  const lineWidth = width.mul(float(1.4).sub(r.div(radius).clamp().mul(0.9))).max(0.001)
  const reach = radius.mul(hash11(cell.mul(7.7).add(seed)).mul(0.45).add(0.6)).toVar()
  return float(1).sub(smoothstep(0, lineWidth, distance))
    .mul(smoothstep(radius.mul(0.06), radius.mul(0.22), r))
    .mul(float(1).sub(smoothstep(reach.sub(0.25), reach, r)))
})

const fractureCell = Fn(([point]) => {
  const cell = point.floor().toVar()
  const local = point.fract().toVar()
  const nearest = float(8).toVar()
  const second = float(8).toVar()
  const id = float(0).toVar()
  Loop(
    { start: -1, end: 2, type: 'int', name: 'j' },
    { start: -1, end: 2, type: 'int', name: 'i' },
    ({ i, j }) => {
      const offset = vec2(float(i), float(j))
      const candidate = cell.add(offset).toVar()
      const delta = offset.add(hash21(dot(candidate, vec2(7.13, 113.17)))).sub(local).toVar()
      const d = dot(delta, delta).toVar()
      If(d.lessThan(nearest), () => {
        second.assign(nearest)
        nearest.assign(d)
        id.assign(hash11(dot(candidate, vec2(31.7, 57.1))))
      }).ElseIf(d.lessThan(second), () => {
        second.assign(d)
      })
    },
  )
  return vec2(second.sqrt().sub(nearest.sqrt()), id)
})

function floorMaterial(palette, time) {
  const values = iceFloorUniforms(palette)
  const material = iceMaterial('Glacial Crown ice sheet (TSL)', values, time, false)
  const u = material.uniforms
  const probe = values.uEnvMap.value
  material.fragmentNode = Fn(() => {
    const local = positionGeometry.xz.mul(u.uOuter).toVar()
    const r = local.length().toVar()
    const radius = u.uRadius
    If(r.greaterThan(u.uFront).or(r.lessThan(u.uInner.sub(0.16))), () => Discard())
    const innerEdge = smoothstep(u.uInner.sub(0.13), u.uInner.add(0.1), r)
    const dir = local.div(r.max(0.0001)).toVar()
    const view = cameraPosition.sub(positionWorld).normalize().toVar()
    const rimNoise = snoise3(vec3(dir.mul(2.6), u.uSeed)).mul(0.1).mul(radius)
    const rim = radius.add(rimNoise).toVar()
    const sheet = float(1).sub(smoothstep(rim.sub(0.1), rim.add(0.1), r)).toVar()
    const reach = r.sub(radius).div(u.uOuter.sub(radius).max(0.05)).toVar()
    const frostPoint = local.mul(u.uFrostScale).toVar()
    const feather = fbm3(vec3(frostPoint, u.uSeed.add(3))).mul(0.5).add(0.5).mul(0.7)
      .add(ridged(vec3(frostPoint.mul(2.3), u.uSeed), 4).sub(0.4).mul(0.5))
    const frost = smoothstep(0.1, 0.75, feather.sub(reach.mul(1.15))).mul(float(1).sub(sheet))
      .mul(float(1).sub(smoothstep(0.8, 1, reach)))

    const normal = vec3(snoise3(vec3(local.mul(5), u.uSeed)).mul(0.05), 1,
      snoise3(vec3(local.mul(5).add(7), u.uSeed)).mul(0.05)).normalize().toVar()
    const frosted = smoothstep(0.25, 0.72, fbm3(vec3(local, 0).mul(2).add(u.uSeed)).mul(0.5).add(0.5)).toVar()
    const body = mix(mix(u.uColorDeep, u.uColorIce, frosted.mul(0.7).add(0.3)), u.uColorFrost, frosted.mul(0.55))
    const half = u.uLightDir.add(view).normalize().toVar()
    const lit = body.mul(dot(normal, u.uLightDir).max(0).mul(0.45).add(0.55)).toVar()
    lit.addAssign(iceReflection(probe, reflect(view.negate(), normal), u.uEnvStrength)
      .mul(fresnel(dot(normal, view).clamp()).mul(0.7).add(0.12)).mul(float(1).sub(frosted.mul(0.5))))
    lit.addAssign(u.uSunColor.mul(dot(normal, half).max(0).pow(110)).mul(u.uSunSpec).mul(float(1).sub(frosted.mul(0.4))))
    const grain = local.mul(60).floor().toVar()
    const facet = hash21(grain.x.add(grain.y.mul(131))).sub(0.5)
    const facetNormal = normal.add(vec3(facet.x, 0, facet.y).mul(0.5)).normalize()
    const twinkle = u.uTime.mul(3).add(hash11(grain.x.mul(3.7).add(grain.y)).mul(40)).sin().mul(0.5).add(0.5)
    lit.addAssign(u.uSunColor.mul(dot(facetNormal, half).max(0).pow(60)).mul(twinkle)
      .mul(u.uSparkle).mul(frosted.mul(0.7).add(0.3)).mul(u.uSunSpec))

    // Parallax through the ice keeps the fractures and haze below its surface.
    const offset = view.xz.mul(u.uDepth.div(view.y.max(0.2))).toVar()
    const deep = local.sub(offset).toVar()
    const fracture = fractureCell(deep.mul(u.uCrackScale).add(u.uSeed)).toVar()
    const web = float(1).sub(smoothstep(0, u.uCrackWidth.mul(u.uCrackScale), fracture.x))
      .mul(fracture.y.mul(0.45).add(0.55))
    const spokes = radialCracks(deep, radius, u.uSpokes, u.uCrackWidth, u.uSeed)
    const ringRadius = radius.mul(snoise3(vec3(dir.mul(3), u.uSeed.add(9))).mul(0.05).add(0.52))
    const ring = float(1).sub(smoothstep(0, u.uCrackWidth.mul(1.3), deep.length().sub(ringRadius).abs()))
      .mul(smoothstep(0.3, 0.6, hash11(polarAngle(deep).mul(3).floor().add(u.uSeed))))
    const crack = web.mul(0.8).max(spokes).max(ring.mul(0.7)).mul(sheet).mul(smoothstep(0, radius.mul(0.25), r))
    const haze = smoothstep(0.35, 0.9, fbm3(vec3(local.sub(offset.mul(2.2)).mul(1.4), u.uSeed.add(5)))
      .mul(0.5).add(0.5)).mul(sheet)
    lit.assign(mix(lit, u.uColorFrost.mul(0.7), haze.mul(0.25)))

    const pulse = u.uTime.mul(1.6).add(r.mul(1.5)).sin().mul(u.uPulse).add(1)
    const foot = square(r.sub(radius).div(0.09)).negate().exp().mul(u.uFootGlow)
    const front = square(u.uFront.sub(r).div(0.22)).negate().exp()
      .mul(float(1).sub(smoothstep(u.uOuter.sub(0.4), u.uOuter, u.uFront))).toVar()
    const glow = u.uColorGlow.mul(crack.mul(u.uCrackGlow).mul(pulse).add(foot)).mul(u.uGlowFade)
      .add(u.uColorFrost.mul(front).mul(2.6)).mul(u.uFade).toVar()
    const alpha = sheet.mul(u.uOpacity).add(frost.mul(u.uFrost)).clamp().max(front.mul(0.9)).mul(u.uFade).toVar()
    If(alpha.lessThan(0.003).and(dot(glow, glow).lessThan(0.000001)), () => Discard())
    return vec4(lit.mul(alpha).add(glow).mul(innerEdge), alpha.mul(innerEdge))
  })()
  return material
}

function crystalMaterial(palette, time) {
  const values = iceCrystalUniforms(palette)
  const material = iceMaterial('Glacial Crown ice blades (TSL)', values, time, true)
  const u = material.uniforms
  const probe = values.uEnvMap.value
  material.fragmentNode = Fn(() => {
    const data = attribute('aData', 'vec2')
    If(data.x.lessThan(0.002), () => Discard())
    const view = cameraPosition.sub(positionWorld).normalize().toVar()
    const normal = select(dot(normalWorld, view).lessThan(0), normalWorld.negate(), normalWorld).toVar()
    const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz
    const up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz
    const screenKey = right.mul(-0.6).add(up.mul(0.75)).add(view.mul(0.35)).normalize()
    const light = mix(u.uLightDir, screenKey, u.uScreenKey).normalize().toVar()
    const ndl = dot(normal, light).toVar()
    const lambert = ndl.mul(0.5).add(0.5)
    const fres = fresnel(dot(normal, view).clamp()).toVar()
    const inclusion = fbm3(positionWorld.sub(view.mul(0.04)).mul(u.uInclusions).add(data.y.mul(3)))
    const frost = smoothstep(0.3, 0.75, inclusion.mul(0.5).add(0.5)).toVar()
    const body = mix(mix(u.uColorDeep, u.uColorIce, lambert.mul(0.65).add(0.35)), u.uColorFrost, frost.mul(0.5))
    const tip = smoothstep(0.25, 1, positionGeometry.y)
    const through = square(ndl.mul(-0.5).add(0.5).clamp()).mul(tip)
    const specular = dot(normal, light.add(view).normalize()).max(0).toVar()
    const lit = body.mul(lambert).add(u.uColorGlow.mul(through).mul(0.5))
      .add(iceReflection(probe, reflect(view.negate(), normal), u.uEnvStrength)
        .mul(fres.mul(0.8).add(0.2)).mul(float(1).sub(frost.mul(0.5))))
      .add(u.uSunColor.mul(specular.pow(90)).mul(u.uSunSpec))
    const twinkle = snoise3(normal.mul(5).add(vec3(data.y.mul(10), u.uTime.mul(1.3), u.uTime.mul(-0.7))))
    const glow = u.uSunColor.mul(smoothstep(0.7, 0.95, twinkle)).mul(specular.pow(6)).mul(1.2)
      .add(u.uColorGlow.mul(fres).mul(u.uRim))
    const fade = data.x.mul(u.uFade)
    const alpha = frost.mul(0.28).add(0.72).mul(fade).mul(u.uOpacity).toVar()
    return vec4(lit.mul(alpha).add(glow.mul(fade)), alpha)
  })()
  return material
}

const crown = abilities.glacialCrown

export function createCombatEffect(group) {
  const time = uniform(0)
  const effect = new GlacialCrown(group, palette => floorMaterial(palette, time), palette => crystalMaterial(palette, time))
  return {
    light: effect.light,
    cast(cast) {
      time.value = 0
      effect.cast(cast.end.x, cast.end.z, crown.innerRadius, crown.radius, cast.lifetime)
    },
    update(dt) {
      time.value += dt
      effect.update(dt)
    },
    clear: () => effect.clear(),
  }
}
