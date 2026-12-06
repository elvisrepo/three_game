// TSL adaptation of the MIT-licensed ribbons and ground field in ../spell-vfx/SnareTrap.ts.
import { AdditiveBlending, DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu'
import {
  Discard, Fn, If, atan, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix,
  cross, float, fwidth, mix, positionGeometry, select, smoothstep, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { abilities } from '../abilities'
import { SnareTrap } from '../spell-vfx/SnareTrap'
import { fbm3, hash11, ridged } from './shaders/tsl/noise.js'

const tau = Math.PI * 2

function snareMaterial(name, values) {
  const material = new MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, depthTest: true, side: DoubleSide,
    blending: AdditiveBlending, toneMapped: false, forceSinglePass: true,
  })
  material.name = name
  material.uniforms = Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, key === 'uTime' ? value : uniform(value.value)]))
  return material
}

const linearNoise = Fn(([x, seed]) => {
  const cell = x.floor().add(seed).toVar()
  return mix(hash11(cell), hash11(cell.add(1)), x.fract()).mul(2).sub(1)
})

function cageMaterial(values, glow) {
  const material = snareMaterial(glow ? 'Voltaic Snare cage halo (TSL)' : 'Voltaic Snare cage core (TSL)', values)
  const u = material.uniforms
  const t = positionGeometry.x
  const side = positionGeometry.y
  const strand = attribute('aStrand', 'float')
  const columnEnd = u.uCountLeash.add(u.uCountColumn)
  const tendrilEnd = columnEnd.add(u.uCountTendril)
  const leash = strand.lessThan(u.uCountLeash)
  const belowTendrils = strand.lessThan(columnEnd)
  const belowRim = strand.lessThan(tendrilEnd)
  const fraction = select(leash, strand.div(u.uCountLeash.max(1)),
    select(belowTendrils, strand.sub(u.uCountLeash).div(u.uCountColumn.max(1)),
      select(belowRim, strand.sub(columnEnd).div(u.uCountTendril.max(1)),
        strand.sub(tendrilEnd).div(u.uCountRim.max(1)))))
  const strike = u.uTime.mul(u.uRestrike.max(0.01)).floor()
  const seed = hash11(strand.mul(7.13).add(u.uSeed).add(strike.mul(3.77))).mul(97)
  const flickerClock = u.uTime.mul(u.uFlickerSpeed).floor()
  const flash = mix(1, hash11(flickerClock.add(strand.mul(3.7)).add(u.uSeed)), u.uStrandFlash)
  const dim = select(belowTendrils, float(1), select(belowRim, u.uTendrilDim, u.uRimDim))

  const path = Fn(([along, f, shapeSeed]) => {
    const point = vec3(0).toVar()
    If(leash, () => {
      point.assign(mix(u.uHand, u.uFront, along))
      point.y.assign(point.y.add(along.mul(Math.PI).sin().mul(u.uLeashSag)).max(u.uLeashCling))
    }).ElseIf(belowTendrils, () => {
      const angle = f.add(along.mul(u.uColumnTwist)).add(u.uTime.mul(u.uColumnSpin)).mul(tau)
      const radius = mix(u.uThroat, u.uColumnSpread, along.pow(u.uColumnCurve))
        .add(smoothstep(0.72, 1, along).mul(u.uColumnFlare)).mul(u.uRadius)
      point.assign(u.uCentre.add(vec3(angle.cos().mul(radius),
        along.pow(u.uHeightCurve).mul(u.uHeight), angle.sin().mul(radius))))
    }).ElseIf(belowRim, () => {
      const drift = hash11(shapeSeed.add(5)).sub(0.5).mul(2).mul(u.uTendrilWander)
      const angle = f.add(u.uTime.mul(u.uTendrilSpin)).mul(tau)
        .add(hash11(shapeSeed).mul(0.4)).add(drift.mul(along.pow(1.4)))
      const radius = mix(u.uTendrilInner, u.uTendrilReach, along.pow(u.uTendrilCurve)).mul(u.uRadius)
      point.assign(u.uCentre.add(vec3(angle.cos().mul(radius),
        u.uTendrilHug.add(along.mul(Math.PI).sin().mul(u.uTendrilArch)), angle.sin().mul(radius))))
    }).Else(() => {
      const angle = f.add(u.uTime.mul(u.uRimSpeed)).add(along.mul(u.uRimSpan)).mul(tau)
        .add(hash11(shapeSeed).mul(0.3))
      const radius = along.mul(6).add(shapeSeed).sin().mul(u.uRimJitter).mul(0.25).add(1).mul(u.uRadius)
      point.assign(u.uCentre.add(vec3(angle.cos().mul(radius),
        u.uTendrilHug.add(along.mul(Math.PI).sin().mul(u.uRimHeight)), angle.sin().mul(radius))))
    })
    return point
  })

  material.vertexNode = Fn(() => {
    const f = fraction.toVar()
    const shapeSeed = seed.toVar()
    const here = path(t, f, shapeSeed).toVar()
    const behind = path(t.sub(0.02).max(0), f, shapeSeed).toVar()
    const ahead = path(t.add(0.02).min(1), f, shapeSeed).toVar()
    const forward = ahead.sub(behind).toVar()
    const tangent = select(forward.length().greaterThan(0.00001), forward.normalize(), vec3(0, 1, 0)).toVar()
    const up = select(tangent.y.abs().greaterThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0))
    const normal = cross(tangent, up).normalize().toVar()
    const binormal = cross(tangent, normal).normalize().toVar()
    const span = select(leash, u.uFront.sub(u.uHand).length(),
      select(belowTendrils, u.uHeight,
        select(belowRim, u.uRadius.mul(u.uTendrilReach.sub(u.uTendrilInner).max(0.05)),
          u.uRadius.mul(u.uRimSpan).mul(tau)))).max(0.01).toVar()
    const amplitude = select(leash, u.uLeashKink, select(belowTendrils, u.uColumnKink,
      select(belowRim, u.uTendrilKink, u.uRimKink)))
    const ends = smoothstep(0, u.uPinch, t).mul(smoothstep(0, u.uPinch, float(1).sub(t)))
    const kink = vec2(0).toVar()
    for (let octave = 0; octave < values.uOctaves.value; octave++) {
      const x = t.mul(span).mul(u.uJitterScale).mul(2 ** octave)
      const scroll = u.uTime.mul(u.uCrawl).mul(1.63 ** octave)
      const random = shapeSeed.add(13 * octave)
      kink.addAssign(vec2(linearNoise(x.add(scroll), random),
        linearNoise(x.add(scroll.mul(1.17)), random.add(71.3))).mul(u.uJitterFalloff.pow(octave)))
    }
    kink.mulAssign(amplitude.mul(u.uJitter).mul(ends))
    If(leash, () => kink.addAssign(vec2(shapeSeed.cos(), shapeSeed.sin())
      .mul(f.sub(0.5).mul(2)).mul(u.uLeashSpread).mul(ends)))
    const offset = normal.mul(kink.x).add(binormal.mul(kink.y)).toVar()
    If(belowTendrils.not(), () => offset.y.mulAssign(0.3))
    const world = here.add(offset).toVar()
    const nextWorld = ahead.add(offset).toVar()
    If(belowTendrils.not(), () => {
      world.y.assign(world.y.max(u.uTendrilHug.mul(0.4)))
      nextWorld.y.assign(nextWorld.y.max(u.uTendrilHug.mul(0.4)))
    })
    const next = nextWorld.sub(world).toVar()
    const axis = select(next.length().greaterThan(0.00001), next.normalize(), tangent)
    const facing = cross(axis, cameraPosition.sub(world).normalize()).toVar()
    const ribbon = select(facing.length().greaterThan(0.0001), facing.normalize(), normal)
    const width = select(leash, u.uLeashWidth, select(belowTendrils, u.uColumnWidth,
      select(belowRim, u.uTendrilWidth, u.uRimWidth)))
    const taper = select(leash.not().and(belowTendrils), mix(1, u.uColumnTaper, t), float(1))
    const halfWidth = u.uWidth.mul(u.uWidthScale).mul(width).mul(taper)
      .mul(mix(1, t.mul(Math.PI).sin().max(0).pow(0.35), 0.85)).mul(flash).mul(u.uFade)
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world.add(ribbon.mul(side).mul(halfWidth)), 1))
  })()

  const along = varying(t)
  const across = varying(side)
  const brightness = varying(flash)
  const strandOpacity = varying(dim)
  material.fragmentNode = Fn(() => {
    const profile = float(1).sub(across.abs().clamp())
      .pow(glow ? u.uGlowFalloff : u.uCoreSharp)
    const color = glow ? mix(u.uColorHalo, u.uColorOuter, profile)
      : mix(mix(u.uColorOuter, u.uColorInner, smoothstep(0, 0.5, profile)),
        u.uColorCore, smoothstep(0.45, 1, profile))
    const flicker = float(1).sub(u.uFlicker.mul(hash11(flickerClock.add(u.uSeed))))
    const alpha = profile.mul(along.mul(Math.PI).sin().max(0).pow(0.35)).mul(flicker)
      .mul(brightness).mul(strandOpacity).mul(u.uFade).mul(u.uPassOpacity).mul(u.uOpacity).toVar()
    If(alpha.lessThan(0.003), () => Discard())
    return vec4(color.mul(u.uGlow).mul(u.uGlobalGlow), alpha)
  })()
  return material
}

function fieldMaterial(values) {
  const material = snareMaterial('Voltaic Snare ground field (TSL)', values)
  const u = material.uniforms
  material.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(vec2(1, -1)).mul(u.uQuadSize).toVar()
    const distance = p.length().toVar()
    const outer = u.uRadius.add(u.uBoundary.mul(0.4)).toVar()
    const inner = u.uRadius.sub(u.uBoundary.mul(0.6)).max(0.01).toVar()
    const aa = fwidth(distance).add(0.02).toVar()
    If(distance.greaterThan(outer.add(aa.mul(4))), () => Discard())
    const band = float(1).sub(smoothstep(outer.sub(aa), outer.add(aa), distance))
      .mul(smoothstep(inner.sub(aa), inner.add(aa), distance))
    const interior = float(1).sub(smoothstep(inner.sub(aa), inner.add(aa), distance)).toVar()
    const radial = distance.div(inner).clamp().toVar()
    const warp = fbm3(vec3(p.mul(0.5), u.uTime.mul(0.2).add(u.uSeed))).mul(u.uWarp)
    const filament = ridged(vec3(p.mul(u.uVeinScale).add(warp), u.uSeed.mul(11).add(u.uTime.mul(u.uCrawl))), 4)
    const veins = smoothstep(mix(0.55, 0.86, u.uVeinSharp), 0.98, filament).mul(interior).mul(u.uVeins)
    const ring = radial.mul(u.uRings).sub(u.uTime.mul(u.uRingSpeed)).mul(tau)
      .cos().mul(0.5).add(0.5).pow(8).mul(interior)
    const angle = atan(p.y, p.x).div(tau).add(0.5)
    const phase = angle.add(u.uTime.mul(u.uSpin)).mul(u.uSpokes).fract()
    const spoke = float(1).sub(smoothstep(0.22, 0.3, phase))
      .mul(smoothstep(inner.sub(u.uSpokeLength), inner, distance))
      .mul(float(1).sub(smoothstep(inner, outer, distance)))
    const core = float(1).sub(smoothstep(0, u.uCoreSize.mul(u.uRadius).max(0.001), distance)).mul(u.uCore)
    const breathe = u.uTime.mul(u.uPulseSpeed).mul(tau).sin().mul(u.uPulse).add(1).toVar()
    const wash = interior.mul(radial.pow(u.uFalloff)).mul(u.uFill)
    const lines = band.mul(u.uBoundaryGlow).add(spoke).add(core).add(ring.mul(0.35)).mul(breathe).toVar()
    const body = wash.add(veins.mul(0.9)).mul(breathe).toVar()
    const alpha = body.add(lines).clamp().mul(u.uFade).mul(u.uOpacity).toVar()
    If(alpha.lessThan(0.004), () => Discard())
    return vec4(u.uColorField.mul(body).add(u.uColorEdge.mul(lines)).mul(u.uGlobalGlow), alpha)
  })()
  return material
}

export function createCombatEffect(group) {
  const effect = new SnareTrap(group, { timeUniform: uniform(0), cage: cageMaterial, field: fieldMaterial })
  return {
    cast: (cast, origin) => effect.cast(origin, cast.end.x, cast.end.z, abilities.voltaicSnare.radius, cast.lifetime),
    update: dt => effect.update(dt),
    clear: () => effect.clear(),
  }
}
