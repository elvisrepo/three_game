// TSL port of the arch aperture and halo in ../linear-ext-vfx/abilities/PortalAbility.js.
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { Discard, Fn, If, float, fwidth, mix, select, smoothstep, uniform, uv, vec2, vec3, vec4 } from 'three/tsl'
import { frame } from '../gen2-vol2-vfx/core/FrameUniforms.js'
import { fbm3 } from '../gen2-vol2-vfx/shaders/tsl/noise.js'

export function verdantGateMaterial({ uniforms, vertexShader, fragmentShader, ...options }, halo) {
  const material = new MeshBasicNodeMaterial({ ...options, forceSinglePass: true })
  material.name = halo ? 'Verdant Gate halo (TSL)' : 'Verdant Gate aperture (TSL)'
  const u = material.uniforms = Object.fromEntries(Object.entries(uniforms).map(([name, { value }]) =>
    [name, frame[name] ?? uniform(value)]))
  material.fragmentNode = Fn(() => {
    const p = vec2(uv().x.sub(0.5).mul(u.uQuadW), uv().y.mul(u.uQuadH)).toVar()
    const halfWidth = u.uHalfWidth.mul(u.uOpen).max(0.05).toVar()
    const spring = u.uSpring.mul(u.uOpen).max(0.05).toVar()
    const arch = select(p.y.lessThanEqual(spring), p.x.abs(), vec2(p.x, p.y.sub(spring)).length())
    const distance = halfWidth.sub(arch).toVar()
    const aa = fwidth(distance).add(0.012).toVar()
    const inside = smoothstep(aa.negate(), aa, distance).toVar()

    if (halo) {
      const glow = distance.negate().max(0).negate().div(u.uHaloWidth.max(0.03)).exp()
      const alpha = glow.mul(float(1).sub(inside)).mul(u.uHalo).mul(u.uOpen)
        .mul(smoothstep(-0.15, 0.3, p.y)).mul(u.uOpacity).toVar()
      If(alpha.lessThan(0.004), () => Discard())
      const color = mix(u.uColorRim, u.uColorMid, 0.4).mul(u.uIgnite.mul(1.8).add(1))
      return vec4(color.mul(u.uGlobalGlow).mul(alpha), alpha)
    }

    If(inside.lessThan(0.004), () => Discard())
    // Differential rotation bends the wisps around the focus without painting
    // a fixed spiral onto the plane.
    const q = vec2(p.x, p.y.sub(spring.mul(u.uFocus))).toVar()
    const r = q.length().div(halfWidth.max(0.2)).toVar()
    const angle = u.uTime.mul(u.uSpin).mul(Math.PI * 2).add(u.uTwist.div(r.max(0.22))).toVar()
    const cs = angle.cos(), sn = angle.sin()
    const shear = vec2(q.x.mul(cs).sub(q.y.mul(sn)), q.x.mul(sn).add(q.y.mul(cs))).mul(u.uNoiseScale).toVar()
    const flow = u.uTime.mul(u.uFlow).toVar()
    const noise = fbm3(vec3(shear, flow)).toVar()
    const warp = fbm3(vec3(shear.mul(2.1).add(noise.mul(1.6)), flow.mul(1.3).add(7)))
    const wisp = noise.mul(0.55).add(warp.mul(0.75)).mul(u.uTurbulence).add(0.5).clamp().toVar()

    const edge = float(1).sub(distance.div(u.uRimWidth.max(0.05))).clamp().pow(u.uRimFalloff).toVar()
    const color = mix(u.uColorDeep, u.uColorMid, wisp.mul(edge.mul(0.5).add(0.45))).toVar()
    color.assign(mix(color, u.uColorRim, edge.mul(u.uRim).clamp()))
    color.addAssign(u.uColorCore.mul(edge.pow(4)).mul(u.uRimHot))
    const core = float(1).sub(r.div(u.uCoreSize.max(0.05))).clamp().pow(2).mul(u.uCore)
    const column = p.x.abs().negate().div(halfWidth.mul(0.5).max(0.05)).exp().mul(u.uColumn)
    color.addAssign(u.uColorMid.mul(core.add(column.mul(wisp.mul(0.6).add(0.4)))))
    const updraft = fbm3(vec3(p.x.mul(3), p.y.mul(0.7).sub(u.uTime.mul(1.7)), 11)).mul(0.5).add(0.5)
    color.addAssign(u.uColorRim.mul(updraft).mul(edge).mul(u.uUpdraft).mul(0.5))
    color.mulAssign(u.uIgnite.mul(2.2).add(1).mul(u.uGlobalGlow))

    const clearing = float(1).sub(r.div(u.uClearSize.max(0.05))).clamp().pow(u.uClearFalloff).mul(u.uClear)
    const body = wisp.mul(0.1).add(edge).add(0.9).clamp().toVar()
    const alpha = inside.mul(u.uOpacity).mul(mix(body, body.mul(wisp.mul(0.55).add(0.2)), clearing)).toVar()
    If(alpha.lessThan(0.004), () => Discard())
    return vec4(color, alpha)
  })()
  return material
}
