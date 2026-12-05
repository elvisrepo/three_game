// TSL adaptation of the MIT-licensed shaders in ../spell-vfx/NovaBeam.ts.
import { AdditiveBlending, DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu'
import {
  Discard, Fn, If, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cross, dot,
  float, max, mix, modelWorldMatrix, normalGeometry, positionGeometry, select, smoothstep, uniform,
  varyingProperty, vec3, vec4,
} from 'three/tsl'
import { abilities } from '../abilities'
import { createBeamUniforms, NovaBeam } from '../spell-vfx/NovaBeam'
import { fbm4, hash11, ridged, snoise3 } from './shaders/tsl/noise.js'

const tau = Math.PI * 2
const nova = abilities.novaBeam

function beamMaterial(pass, clock) {
  const u = Object.fromEntries(Object.entries(createBeamUniforms(pass, clock)).map(([key, value]) =>
    [key, key === 'uTime' ? clock : uniform(value.value)]))
  const material = new MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, depthTest: true, blending: AdditiveBlending,
    side: DoubleSide, toneMapped: false, forceSinglePass: true,
  })
  material.name = 'Nova Beam ' + ['core', 'shell', 'halo', 'coils', 'rings', 'orb'][pass] + ' (TSL)'
  material.uniforms = u

  const along = varyingProperty('float')
  const across = varyingProperty('float')
  const facing = varyingProperty('float')
  const orbNormal = varyingProperty('vec3')
  const orbView = varyingProperty('vec3')
  const orbDisplacement = varyingProperty('float')
  const project = world => cameraProjectionMatrix.mul(cameraViewMatrix).mul(world)
  const radius = Fn(([t]) => {
    const x = t.clamp()
    const throb = x.mul(u.uThrobScale).sub(clock.mul(u.uThrobSpeed)).mul(tau).sin().mul(u.uThrob).add(1)
    const flare = smoothstep(float(1).sub(u.uFlareWidth), 1, x).mul(u.uFlare).add(1)
    return mix(u.uRadiusNear, u.uRadius, x.pow(u.uRadiusCurve)).mul(throb).mul(flare)
      .mul(u.uRadiusScale).mul(u.uWidthFade).max(0.0001)
  })
  const axis = Fn(([t, normal, binormal]) => {
    const a = t.mul(u.uWanderScale)
    const h = clock.mul(u.uWanderSpeed)
    const x = snoise3(vec3(a, h, u.uSeed))
    const y = snoise3(vec3(a.add(31.7), h, u.uSeed.add(7.3)))
    return mix(u.uOrigin, u.uTarget, t)
      .add(normal.mul(x).add(binormal.mul(y)).mul(u.uWander).mul(t.clamp().mul(Math.PI).sin()))
  })
  const radial = (angle, normal, binormal) => normal.mul(angle.cos()).add(binormal.mul(angle.sin()))
  const coil = Fn(([t, phase, normal, binormal]) => {
    const angle = t.mul(u.uCoilTurns).add(clock.mul(u.uCoilSpeed)).add(phase).mul(tau)
    const reach = radius(t).mul(u.uCoilRadius).mul(t.clamp().pow(3).mul(u.uCoilFlare).add(1))
    return axis(t, normal, binormal).add(radial(angle, normal, binormal).mul(reach))
  })

  material.vertexNode = Fn(() => {
    if (pass === 5) {
      const noise = normalGeometry.mul(u.uOrbScale).add(u.uSeed.mul(3.1)).sub(vec3(0, clock.mul(u.uOrbFlow), 0)).toVar()
      const displacement = fbm4(noise).mul(0.6).add(ridged(noise.mul(1.4), 4).mul(0.4)).toVar()
      const world = modelWorldMatrix.mul(vec4(positionGeometry.add(normalGeometry.mul(displacement).mul(u.uOrbTurbulence)), 1)).toVar()
      orbNormal.assign(modelWorldMatrix.mul(vec4(normalGeometry, 0)).xyz.normalize())
      orbView.assign(cameraPosition.sub(world.xyz))
      orbDisplacement.assign(displacement)
      return project(world)
    }

    const direction = u.uTarget.sub(u.uOrigin).normalize().toVar()
    const normal = u.uSide.sub(direction.mul(dot(u.uSide, direction))).normalize().toVar()
    const binormal = cross(direction, normal).normalize().toVar()
    const t = positionGeometry.x
    const band = positionGeometry.y
    if (pass === 4) {
      const phase = attribute('aRing', 'float').div(u.uRingCount).add(clock.mul(u.uRingSpeed)).add(u.uSeed.mul(0.37)).fract().toVar()
      const reach = radius(phase).mul(mix(u.uRingInner, u.uRingOuter, t)).mul(phase.mul(u.uRingSwell).add(1))
      along.assign(phase)
      across.assign(t)
      return project(vec4(axis(phase, normal, binormal).add(radial(band.mul(tau), normal, binormal).mul(reach)), 1))
    }
    along.assign(t)
    across.assign(band)
    if (pass === 3) {
      const strand = attribute('aStrand', 'float')
      const phase = strand.div(u.uCoils).add(hash11(strand.mul(5.31).add(u.uSeed)).mul(0.12)).toVar()
      const here = coil(t, phase, normal, binormal).toVar()
      const step = select(t.greaterThan(0.985), float(-0.015), float(0.015)).toVar()
      const tangent = coil(t.add(step), phase, normal, binormal).sub(here).mul(step.sign()).normalize()
      const perpendicular = cross(tangent, cameraPosition.sub(here).normalize()).toVar()
      const ribbon = select(perpendicular.length().greaterThan(0.0001), perpendicular.normalize(), normal)
      const width = u.uCoilWidth.mul(mix(1, u.uCoilWidthTip, t.clamp()))
        .mul(smoothstep(0, 0.05, t)).mul(u.uWidthFade).mul(u.uFade)
      return project(vec4(here.add(ribbon.mul(band).mul(width)), 1))
    }

    const angle = band.mul(tau)
    const ring = radial(angle, normal, binormal).toVar()
    const ripple = snoise3(vec3(angle.cos().mul(u.uRippleBands), angle.sin().mul(u.uRippleBands),
      t.mul(u.uRippleScale).sub(clock.mul(u.uRippleSpeed)).add(u.uSeed)))
    const here = axis(t, normal, binormal).add(ring.mul(radius(t)).mul(ripple.mul(u.uRipple).add(1))).toVar()
    facing.assign(dot(cameraPosition.sub(here).normalize(), ring).abs())
    return project(vec4(here, 1))
  })()

  material.fragmentNode = Fn(() => {
    const color = vec3(0).toVar()
    const alpha = float(0).toVar()
    if (pass === 5) {
      const rim = float(1).sub(dot(orbView.normalize(), orbNormal.normalize()).abs()).pow(u.uOrbRim)
      const filaments = smoothstep(0.74, 0.98, ridged(orbNormal.mul(u.uOrbBands)
        .add(vec3(0, clock.mul(u.uOrbFlow).mul(2), 0)).add(u.uSeed), 4)).toVar()
      const heat = orbDisplacement.mul(0.5).add(0.5).clamp()
      color.assign(mix(mix(u.uColorOuter, u.uColorInner, heat), u.uColorCore, filaments.add(rim.mul(0.35)).clamp())
        .add(u.uColorCore.mul(filaments).mul(1.6)))
      alpha.assign(rim.mul(0.9).add(filaments.mul(0.75)).add(0.2).mul(u.uCharge))
    } else {
      const tip = max(u.uTipLength, 0.001)
      const drawn = float(1).sub(smoothstep(u.uProgress.sub(tip), u.uProgress, along)).toVar()
      If(drawn.lessThanEqual(0.002), () => Discard())
      if (pass === 3) {
        const profile = float(1).sub(across.abs().clamp()).pow(u.uCoilSharp)
        const pulse = along.mul(u.uCoilPulseFreq).sub(clock.mul(u.uCoilPulseSpeed)).mul(tau).sin().mul(0.5).add(0.5)
        color.assign(mix(u.uColorCoilEdge, u.uColorCoil, profile).add(u.uColorCore.mul(pulse).mul(profile).mul(u.uCoilPulse)))
        alpha.assign(profile.mul(mix(float(1).sub(u.uCoilPulse.mul(0.5)), 1, pulse)))
      } else if (pass === 4) {
        const profile = float(1).sub(across.mul(2).sub(1).abs()).clamp().pow(u.uRingSharp)
        color.assign(mix(u.uColorRing, u.uColorCore, profile))
        alpha.assign(profile.mul(mix(1, u.uRingFade, along)))
      } else {
        const angle = across.mul(tau)
        const flow = ridged(vec3(along.mul(u.uStreakScale).sub(clock.mul(u.uFlowSpeed)),
          angle.cos().mul(u.uStreakBands), angle.sin().mul(u.uStreakBands).add(u.uSeed)), 4)
        const streak = smoothstep(mix(0.42, 0.86, u.uStreakSharp), 0.99, flow).mul(u.uStreak)
        const outward = float(1).sub(facing.clamp())
        const axisward = facing.clamp().pow(u.uCoreSharp)
        if (pass === 0) {
          color.assign(mix(u.uColorInner, u.uColorCore, streak.add(0.35).clamp()))
          alpha.assign(u.uCoreFill.mul(mix(0.28, 1, axisward)).add(streak.mul(0.35)))
        } else if (pass === 1) {
          const rim = outward.pow(u.uEdgePower)
          color.assign(mix(u.uColorOuter, u.uColorInner, rim.mul(0.55).add(streak).clamp())
            .add(u.uColorCore.mul(streak).mul(u.uStreakGlow)))
          alpha.assign(rim.mul(u.uShellRim).add(u.uShellFill.mul(mix(0.12, 1, axisward))).add(streak.mul(0.4)))
        } else {
          const halo = outward.pow(u.uHaloRim)
          color.assign(mix(u.uColorHalo, u.uColorOuter, halo))
          alpha.assign(halo)
        }
        const mouth = float(1).sub(smoothstep(0, u.uMouthLength, along)).mul(u.uMouthGlow)
        const lead = smoothstep(u.uProgress.sub(tip.mul(2)), u.uProgress, along).mul(u.uTipGlow)
        color.addAssign(u.uColorCore.mul(mouth.add(lead)))
        alpha.addAssign(mouth.mul(0.2).add(lead.mul(0.18)))
      }
      alpha.mulAssign(drawn)
    }
    alpha.mulAssign(u.uFade.mul(u.uOpacity).mul(u.uPassOpacity))
    If(alpha.lessThan(0.003), () => Discard())
    return vec4(color.mul(u.uGlow).mul(u.uGlobalGlow), alpha)
  })()
  return material
}

export function createCombatEffect(group) {
  const effect = new NovaBeam(group, 'ice', beamMaterial, uniform(0))
  return {
    cast: (cast, origin, direction) => effect.cast(origin, direction, cast.length, nova.width, cast.lifetime),
    update: dt => effect.update(dt),
    clear: () => effect.clear(),
  }
}
