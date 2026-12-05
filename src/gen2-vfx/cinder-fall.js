import { Color, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu'
import {
  Fn, attribute, cross, dot, float, max, min, mix, normalView, normalWorld, positionLocal,
  positionViewDirection, smoothstep, uniform, uv, vec3, vec4,
} from 'three/tsl'
import { abilities } from '../abilities'
import { MeteorImpact } from '../spell-vfx/MeteorImpact'
import { MeteorRocks } from '../spell-vfx/MeteorRocks'
import { fbm3, hash13, snoise3 } from './shaders/tsl/noise.js'

const cinder = abilities.cinderFall

function rockMaterial(clock) {
  const material = new MeshStandardNodeMaterial({ roughness: 0.94, flatShading: true })
  material.name = 'Cinder Fall meteor (TSL)'
  const charge = uniform(0)
  const heading = uniform(new Vector3(0, 0, 1))
  material.userData.uniforms = { uCharge: charge, uHeading: heading }
  const seed = attribute('aSeed', 'float')
  const rockHeat = attribute('aHeat', 'float')
  const stone = uniform(new Color(0x4a4038))
  const char = uniform(new Color(0x191411))
  const crack = uniform(new Color(0xff5a00))
  const hot = uniform(new Color(0xffdca0))

  const surface = Fn(() => {
    const p = positionLocal.mul(2.4).add(seed.mul(19)).toVar()
    const seam = min(fbm3(p).abs(), fbm3(p.mul(2.7).add(11.3)).abs().div(0.65)).toVar()
    const width = charge.mul(0.08).add(0.1).toVar()
    const fissure = float(1).sub(smoothstep(width.mul(0.35), width, seam)).toVar()
    return vec3(fissure, float(1).sub(smoothstep(width, width.mul(2), seam)),
      float(1).sub(smoothstep(0, width.mul(0.45), seam)))
  })().toVar()

  const facing = dot(normalView, positionViewDirection).clamp().toVar()
  const face = cross(positionLocal.dFdx(), positionLocal.dFdy()).normalize()
  const facet = hash13(face.mul(37).add(seed).add(0.5))
  const mottle = fbm3(positionLocal.mul(3.4).add(seed.mul(31))).mul(0.5).add(0.5)
  const body = mix(stone, char, smoothstep(0.3, 0.85, mottle))
    .mul(facet.sub(0.5).mul(0.35).add(1))
    .mul(mix(0.55, 1, smoothstep(0.55, 1, positionLocal.length())))
  material.colorNode = mix(body, char, surface.y.mul(0.8))
    .mul(float(1).sub(surface.x.mul(0.92))).mul(mix(0.55, 1.15, facing))
  const pulse = snoise3(positionLocal.mul(4).add(vec3(0, clock.mul(0.9), 0)).add(seed.mul(7)))
  const flow = mix(1, pulse.mul(0.5).add(0.5).mul(0.75).add(0.45), 0.7)
  const rim = float(1).sub(facing).pow(2.2)
  const lead = dot(normalWorld, heading).clamp().pow(2.6)
  const glow = mix(crack, hot, surface.z.pow(2)).mul(surface.x).mul(flow).mul(3.2)
    .add(crack.mul(rim).mul(1.1).add(hot.mul(lead).mul(1.6)).mul(charge.pow(2)))
    .mul(rockHeat).toVar()
  material.emissiveNode = glow.div(glow.mul(0.22).add(1))
  return material
}

function craterMaterial() {
  const age = uniform(0)
  const fade = uniform(0)
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false })
  material.name = 'Cinder Fall crater (TSL)'
  material.fragmentNode = Fn(() => {
    const point = uv().mul(2).sub(1).toVar()
    const radius = point.length().toVar()
    const angle = point.y.atan(point.x.add(0.00001))
    const ragged = snoise3(vec3(point.mul(5.7), 7.2)).mul(0.13)
    const foot = float(1).sub(smoothstep(0.73, 1.03, radius.add(ragged))).toVar()
    const eruption = age.mul(-5.1).exp().toVar()
    const seam = min(snoise3(vec3(point.mul(4.6), 12)).abs(), snoise3(vec3(point.mul(8.4), 16)).abs().add(0.035))
    const plate = snoise3(vec3(point.mul(19), 4.2)).mul(0.5).add(0.5).toVar()
    const fissure = float(1).sub(smoothstep(0.018, 0.081, seam)).mul(foot).toVar()
    const ember = smoothstep(0.69, 0.97, plate).mul(foot).mul(0.35)
    const waveOffset = radius.sub(age.mul(3.6)).mul(15)
    const rimOffset = radius.sub(0.91).sub(angle.mul(11).cos().mul(0.025)).mul(15)
    const wave = waveOffset.mul(waveOffset).negate().exp().mul(eruption).toVar()
    const rim = rimOffset.mul(rimOffset).negate().exp().mul(eruption)
    const ash = mix(vec3(0.017, 0.01, 0.008), vec3(0.081, 0.036, 0.02), plate)
    const gold = vec3(1, 0.46, 0.07)
    const heat = fissure.mul(0.85).add(ember).mul(age.mul(-0.92).exp().mul(0.68).add(0.32)).toVar()
    const coals = mix(vec3(0.89, 0.10, 0.009), gold, heat.add(eruption.mul(0.28)).clamp())
    const intensity = max(fissure.mul(0.94), eruption.mul(0.11))
    const opacity = foot.mul(0.79).add(intensity.mul(0.25)).add(wave).mul(fade).clamp()
    return vec4(mix(ash, coals, heat).add(gold.mul(wave.add(rim.mul(0.48)))), opacity)
  })()
  return { material, age, fade }
}

export function createCombatEffect(group) {
  const clock = uniform(0)
  const rocks = new MeteorRocks(group, rockMaterial, clock)
  const impact = new MeteorImpact(group, craterMaterial())
  return {
    light: impact.light,
    cast(cast, origin) {
      rocks.cast(origin, cast.end.x, cast.end.z, cinder.flight)
      impact.cast(origin, cast.end.x, cast.end.z, cinder.radius, cinder.flight, cast.lifetime)
    },
    update(dt) {
      rocks.update(dt)
      impact.update(dt)
    },
    clear() {
      rocks.clear()
      impact.clear()
    },
  }
}
