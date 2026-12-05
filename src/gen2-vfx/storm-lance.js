// TSL adaptation of the MIT-licensed bolt shader in ../spell-vfx/LightningMaterial.ts.
import { AdditiveBlending, Color, DoubleSide, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu'
import {
  Discard, Fn, If, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix,
  clamp, cross, dot, float, mix, positionGeometry, select, smoothstep, uniform, varying, vec2, vec4,
} from 'three/tsl'
import { abilities } from '../abilities'
import { BoltPass } from '../spell-vfx/LightningMaterial'
import { StormLance } from '../spell-vfx/StormLance'
import { GLOBAL, THUNDER } from '../spell-vfx/legacySettings'
import { hash11 } from './shaders/tsl/noise.js'

const settings = THUNDER
const tau = Math.PI * 2

const linearNoise = Fn(([x, seed]) => {
  const cell = x.floor().add(seed).toVar()
  return mix(hash11(cell), hash11(cell.add(1)), x.fract()).mul(2).sub(1)
})

function boltPass(pass) {
  const glow = pass === BoltPass.GLOW
  const clock = uniform(0), seed = uniform(0), progress = uniform(0), fade = uniform(1)
  const origin = uniform(new Vector3()), target = uniform(new Vector3()), side = uniform(new Vector3())
  const core = uniform(new Color()), inner = uniform(new Color()), outer = uniform(new Color()), halo = uniform(new Color())
  const t = positionGeometry.x
  const edge = positionGeometry.y
  const strand = attribute('aStrand', 'float')
  const radial = strand.div(Math.max(1, Math.round(settings.strands) - 1))
  const flickerClock = clock.mul(settings.flickerSpeed).floor()
  const flash = mix(1, hash11(flickerClock.add(strand.mul(3.7)).add(seed)), settings.strandFlash)

  const boltPoint = Fn(([along, shapeSeed, normal, binormal, span]) => {
    const axis = mix(origin, target, along).toVar()
    axis.y.addAssign(along.mul(Math.PI).sin().mul(settings.sag))
    const ends = smoothstep(0, settings.pinch, along)
      .mul(mix(1, smoothstep(0, settings.pinch, float(1).sub(along)), settings.converge))
    const kink = vec2(0).toVar()
    // Linear interpolation keeps the corners sharp as the kinks travel along the ribbon.
    for (let octave = 0; octave < Math.round(settings.octaves); octave++) {
      const frequency = settings.jitterScale * GLOBAL.noiseFrequency * 2 ** octave
      const scroll = clock.mul(settings.crawl * GLOBAL.noiseSpeed * 1.63 ** octave)
      const x = along.mul(span).mul(frequency)
      const random = shapeSeed.add(13 * octave)
      kink.addAssign(vec2(linearNoise(x.add(scroll), random),
        linearNoise(x.add(scroll.mul(1.17)), random.add(71.3))).mul(settings.jitterFalloff ** octave))
    }
    const angle = shapeSeed.add(along.mul(settings.twist)).add(clock.mul(settings.twistSpeed)).mul(tau)
    const reach = mix(settings.spreadNear, settings.spread, along.clamp().pow(settings.spreadCurve)).mul(radial)
    const offset = kink.mul(settings.jitter * GLOBAL.randomness * GLOBAL.noiseStrength).mul(ends)
      .add(vec2(angle.cos(), angle.sin()).mul(reach)).toVar()
    return axis.add(normal.mul(offset.x)).add(binormal.mul(offset.y))
  })

  const material = new MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, depthTest: true, side: DoubleSide,
    blending: AdditiveBlending, toneMapped: false, forceSinglePass: true,
  })
  material.name = glow ? 'Storm Lance halo (TSL)' : 'Storm Lance core (TSL)'
  material.vertexNode = Fn(() => {
    const delta = target.sub(origin).toVar()
    const span = delta.length().max(0.01).toVar()
    const direction = delta.div(span).toVar()
    const normal = side.sub(direction.mul(dot(side, direction))).normalize().toVar()
    const binormal = cross(direction, normal).normalize().toVar()
    const strike = clock.mul(settings.restrike).floor()
    const shapeSeed = hash11(strand.mul(7.13).add(seed).add(strike.mul(3.77))).mul(97).toVar()
    const here = boltPoint(t, shapeSeed, normal, binormal, span).toVar()
    const step = select(t.greaterThan(0.98), float(-0.02), float(0.02)).toVar()
    const forward = boltPoint(t.add(step), shapeSeed, normal, binormal, span).sub(here).mul(step.sign())
    const facing = cross(forward.normalize(), cameraPosition.sub(here).normalize()).toVar()
    const ribbon = select(facing.length().greaterThan(0.0001), facing.normalize(), normal)
    const width = float(settings.width * (glow ? settings.glowWidth : 1))
      .mul(mix(1, settings.widthTip, t.clamp().pow(settings.widthCurve)))
      .mul(mix(settings.coreWidth, 1, radial)).mul(flash).mul(fade)
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(here.add(ribbon.mul(edge).mul(width)), 1))
  })()
  const along = varying(t)
  const across = varying(edge)
  const branch = varying(radial)
  const brightness = varying(flash)
  material.fragmentNode = Fn(() => {
    const drawn = float(1).sub(smoothstep(progress.sub(settings.tipLength), progress, along))
    const profile = float(1).sub(clamp(across.abs(), 0, 1)).pow(glow ? settings.glowFalloff : settings.coreSharp)
    const color = glow ? mix(halo, outer, profile)
      : mix(mix(outer, inner, smoothstep(0, 0.5, profile)), core, smoothstep(0.45, 1, profile))
    const tip = smoothstep(progress.sub(settings.tipLength * 2), progress, along).mul(settings.tipGlow)
    const flicker = float(1).sub(hash11(flickerClock.add(seed)).mul(settings.flicker))
    const alpha = profile.mul(drawn).mul(flicker).mul(brightness).mul(fade)
      .mul(settings.opacity * GLOBAL.opacity * (glow ? settings.glowOpacity : 1))
      .mul(mix(1, settings.branchDim, branch)).toVar()
    If(alpha.lessThan(0.003), () => Discard())
    return vec4(color.add(core.mul(tip)).mul(settings.glow * GLOBAL.glow), alpha)
  })()
  return {
    material,
    sync(state, palette) {
      origin.value.copy(state.origin)
      target.value.copy(state.target)
      side.value.copy(state.side)
      clock.value = state.age
      seed.value = state.seed
      progress.value = state.progress
      fade.value = state.fade
      core.value.setHex(palette.core)
      inner.value.setHex(palette.inner)
      outer.value.setHex(palette.outer)
      halo.value.setHex(palette.halo)
    },
  }
}

export function createCombatEffect(group) {
  const effect = new StormLance(group, boltPass)
  return {
    light: effect.light,
    cast: (cast, origin, direction) => effect.cast(origin, direction, cast.length, abilities.stormLance.speed, cast.lifetime),
    update: dt => effect.update(dt),
    clear: () => effect.clear(),
  }
}
