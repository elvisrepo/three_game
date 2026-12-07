import * as THREE from 'three'
import { crucibleBeamWidth, crucibleFireLane, crucibleMarkRadius, crucibleTiming } from './crucible'
import type { Effect, Game } from './game'
import { noiseGLSL } from './spell-vfx/glslNoise'
import { NovaBeam } from './spell-vfx/NovaBeam'

const surfaceVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const beamLaneFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uAge, uPower, uImpact;
  void main() {
    float side = abs(vUv.x * 2.0 - 1.0);
    float rails = smoothstep(0.90, 0.975, side);
    float taper = smoothstep(0.0, 0.035, vUv.y) * (1.0 - smoothstep(0.97, 1.0, vUv.y));
    float arrow = fract((1.0 - vUv.y) * 10.0 + side * 0.58 - uAge * 3.5);
    float chevron = smoothstep(0.56, 0.62, arrow) * (1.0 - smoothstep(0.68, 0.80, arrow));
    float spine = exp(-side * side * 53.0);
    float flare = uImpact * exp(-uAge * 8.0);
    vec3 color = mix(vec3(1.0, 0.12, 0.025), vec3(1.0, 0.78, 0.33), max(rails, flare * spine));
    float alpha = rails * (0.53 + uPower * 0.26) + taper *
      (0.13 + chevron * 0.24 + spine * (0.12 + uPower * 0.28) + flare * 0.42);
    gl_FragColor = vec4(color, alpha * mix(1.0, uPower, uImpact));
  }
`

const fireLaneFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uAge, uPower, uImpact;
  ${noiseGLSL}
  void main() {
    vec2 edges = min(vUv, 1.0 - vUv);
    float frame = 1.0 - smoothstep(0.012, 0.025, min(edges.x, edges.y * 2.8));
    float stripe = step(0.67, fract(vUv.y * 13.0 + vUv.x * 3.0));
    float noise = snoise(vec3(vUv * vec2(6.0, 18.0), uAge * 2.3));
    float embers = exp(-abs(noise) * 8.0);
    float hot = (0.20 + 0.58 * embers) * uImpact;
    float marking = 0.12 + frame * 0.59 + stripe * 0.13;
    vec3 color = mix(vec3(1.0, 0.17, 0.024), vec3(1.0, 0.74, 0.29), max(frame * 0.8, hot));
    gl_FragColor = vec4(color, min(0.95, marking * uPower + hot));
  }
`

const sealFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uAge, uPower, uImpact;
  ${noiseGLSL}
  float line(float d, float width) {
    return 1.0 - smoothstep(width, width + max(0.004, fwidth(d)), abs(d));
  }
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r >= 1.0) discard;
    float angle = atan(p.y, p.x);
    float band = line(r - 0.966, 0.012) + 0.52 * line(r - 0.815, 0.007)
      + 0.52 * line(r - 0.73, 0.006);
    // Repeat angular strokes with a different cut in every glyph.
    float sector = (angle + 3.142) * 3.82;
    float u = fract(sector) - 0.5;
    float v = (r - 0.89) * 13.0;
    float variant = hash11(floor(sector) + 1.7);
    float glyph = max(line(u + 0.13, 0.044), line(v + u * (0.5 + variant), 0.11));
    glyph *= step(abs(u), 0.30) * step(abs(v), 0.52);
    float knot = line(r - (0.51 + cos(angle * 3.0) * 0.17), 0.007)
      + line(r - (0.51 - cos(angle * 3.0) * 0.17), 0.007);
    float tone = snoise(vec3(p * 5.6, 0.19)) + 0.22 * snoise(vec3(p * 15.0, 4.0));
    float fissures = exp(-abs(tone) * 12.0) * smoothstep(0.25, 0.67, r);
    float flow = 0.55 + 0.45 * snoise(vec3(p * 4.5, uAge * 2.2));
    float wave = uImpact * line(r - min(0.97, uAge * 2.9), 0.075) * exp(-uAge * 5.8);
    float ink = min(1.0, band + glyph * 0.7 + knot * 0.52 + wave);
    float heat = fissures * (0.25 + flow * 0.75) * (0.30 + uImpact * 0.70);
    vec3 color = mix(vec3(0.67, 0.061, 0.016), vec3(1.0, 0.71, 0.26), clamp(ink + heat, 0.0, 1.0));
    gl_FragColor = vec4(color, (0.16 + ink * 0.68 + heat * 0.3) * uPower);
  }
`

const flameFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uAge, uPower, uImpact;
  ${noiseGLSL}
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float flameHeight = vUv.y;
    float wing = 0.85 - flameHeight * 0.62;
    float turbulence = snoise(vec3(p.x * 2.1, flameHeight * 3.6 - uAge * 4.2, uImpact * 7.0));
    float filaments = snoise(vec3(p.x * 6.2, flameHeight * 2.6 - uAge * 6.8, uImpact + 3.5));
    float edge = abs(p.x + turbulence * 0.22) / wing;
    float body = 1.0 - smoothstep(0.18, 1.0, edge + filaments * 0.24);
    body *= smoothstep(0.0, 0.10, flameHeight) * (1.0 - smoothstep(0.36, 1.0, flameHeight));
    float heat = clamp(body * 0.72 + turbulence * 0.40, 0.0, 1.0);
    vec3 color = mix(vec3(1.0, 0.09, 0.014), vec3(1.0, 0.82, 0.31), heat * heat);
    gl_FragColor = vec4(color, uPower * body);
  }
`

function spellMaterial(fragmentShader: string, additive = false) {
  return new THREE.ShaderMaterial({
    uniforms: { uAge: { value: 0 }, uPower: { value: 0 }, uImpact: { value: 0 } },
    vertexShader: surfaceVertex, fragmentShader, transparent: true, depthWrite: false,
    side: additive ? THREE.DoubleSide : THREE.FrontSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  })
}

function floorEffect(fragmentShader: string) {
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), spellMaterial(fragmentShader))
}

class Embers {
  private readonly pose = new THREE.Object3D()
  readonly mesh: THREE.InstancedMesh

  constructor(count: number) {
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }), count)
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const color = new THREE.Color()
    for (let i = 0; i < count; i++) {
      color.setHex(i % 3 === 0 ? 0xffdc8f : i % 3 === 1 ? 0xff8740 : 0xff491b)
      this.mesh.setColorAt(i, color)
    }
    this.mesh.visible = false
  }

  update(age: number, strength: number, spread: number, rising: boolean) {
    this.mesh.visible = strength > 0
    if (!this.mesh.visible) return
    for (let i = 0; i < this.mesh.count; i++) {
      const phase = rising ? (age * (0.62 + i % 4 * 0.08) + i * 0.38196) % 1 : Math.min(1, age * (1.35 + i % 5 * 0.3))
      const angle = i * 2.39996 + phase * 0.47
      const radius = spread * (rising ? 0.18 + (i % 11) * 0.07 + phase * 0.12 : 0.12 + phase * (0.40 + i % 7 * 0.085))
      const height = rising ? phase * (0.8 + i % 5 * 0.51) : Math.sin(phase * Math.PI) * (0.8 + i % 6 * 0.23)
      const size = (0.035 + i % 5 * 0.012) * strength * Math.sin(phase * Math.PI)
      this.pose.position.set(Math.cos(angle) * radius, 0.15 + height, Math.sin(angle) * radius)
      this.pose.scale.set(size, size * (rising ? 2.3 : 3.5), size)
      this.pose.rotation.set(angle * 0.4, angle, -angle * 0.28)
      this.pose.updateMatrix()
      this.mesh.setMatrixAt(i, this.pose.matrix)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

export class CrucibleEffects {
  readonly group = new THREE.Group()
  private readonly beam = new NovaBeam(this.group, 'furnace')
  private readonly lane = floorEffect(beamLaneFragment)
  private readonly entranceFire = floorEffect(fireLaneFragment)
  private readonly seal = floorEffect(sealFragment)
  private readonly charge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), spellMaterial(flameFragment, true))
  private readonly flames = Array.from({ length: 6 }, () =>
    new THREE.Mesh(new THREE.PlaneGeometry(1, 1), spellMaterial(flameFragment, true)))
  private readonly sealEmbers = new Embers(54)
  private readonly impactEmbers = new Embers(26)
  private readonly beamLight = new THREE.PointLight(0xff7c32, 0, 8)
  private readonly sealLight = new THREE.PointLight(0xff4c16, 0, 8)
  private readonly origin = new THREE.Vector3()
  private readonly direction = new THREE.Vector3()
  private impact: Effect | undefined
  private impactAge = 0

  constructor() {
    this.group.name = 'Veyr spell effects'
    this.group.add(this.lane, this.seal, this.charge, ...this.flames, this.sealEmbers.mesh, this.impactEmbers.mesh, this.beamLight, this.sealLight)
    this.entranceFire.name = 'Crucible entrance fire lane'
    this.entranceFire.position.set(crucibleFireLane.x, 0.064, crucibleFireLane.z)
    this.entranceFire.scale.set(crucibleFireLane.width, 1, crucibleFireLane.depth)
    this.entranceFire.visible = false
    this.entranceFire.renderOrder = 8
    this.group.add(this.entranceFire)
    this.seal.scale.setScalar(crucibleMarkRadius * 2)
    for (const mesh of [this.lane, this.seal, this.charge, ...this.flames]) {
      mesh.visible = false
      mesh.renderOrder = mesh === this.lane || mesh === this.seal ? 8 : 14
    }
  }

  update(game: Game, camera: THREE.Camera) {
    const entranceAge = game.crucibleFireAge
    this.entranceFire.visible = entranceAge !== undefined
    if (entranceAge !== undefined) {
      const { warning, burn } = crucibleFireLane
      this.entranceFire.material.uniforms.uAge.value = entranceAge
      this.entranceFire.material.uniforms.uImpact.value = entranceAge >= warning
        ? Math.min(1, (warning + burn - entranceAge) * 5) : 0
      this.entranceFire.material.uniforms.uPower.value = entranceAge >= warning ? 0.7
        : 0.58 + (entranceAge / warning) * (0.28 + Math.sin(entranceAge * 14) * 0.14)
    }
    const veyr = game.enemies.find(enemy => enemy.kind === 'veyr')
    const strike = veyr?.hp ? veyr.strike : null
    const impact = game.effects.find(effect => effect.kind === 'crucible-beam')
    const from = impact?.from ?? strike?.beam?.origin
    const end = impact?.center ?? strike?.beam?.end
    this.lane.visible = !!from && !!end
    this.charge.visible = !!strike?.beam
    this.beamLight.intensity = 0
    this.impactEmbers.mesh.visible = false
    if (from && end) {
      const dx = end.x - from.x
      const dz = end.z - from.z
      const length = Math.hypot(dx, dz)
      const age = impact ? impact.duration - impact.life : strike!.duration - strike!.remaining
      const power = impact ? impact.life / impact.duration : age / strike!.duration
      this.lane.position.set((from.x + end.x) / 2, 0.064, (from.z + end.z) / 2)
      this.lane.rotation.y = Math.atan2(dx, dz)
      this.lane.scale.set(crucibleBeamWidth * 2, 1, length)
      this.lane.material.uniforms.uAge.value = age
      this.lane.material.uniforms.uPower.value = power
      this.lane.material.uniforms.uImpact.value = Number(!!impact)
      if (impact) {
        if (this.impact !== impact) {
          this.origin.set(from.x, 0, from.z)
          this.direction.set(dx, 0, dz).normalize()
          this.beam.cast(this.origin, this.direction, length, 0.52, impact.duration, 2.15)
          this.impactAge = 0
        }
        this.beam.update(Math.max(0, age - this.impactAge))
        this.impactAge = age
        this.impactEmbers.mesh.position.set(end.x - this.direction.x * 0.3, 0.12, end.z - this.direction.z * 0.3)
        this.impactEmbers.update(age, power, 0.92, false)
        this.beamLight.position.set(end.x, 1.35, end.z)
        this.beamLight.intensity = 32 * power * power
      } else {
        this.charge.position.set(from.x, 2.01, from.z)
        this.charge.quaternion.copy(camera.quaternion)
        this.charge.scale.setScalar(0.65 + power * 1.8)
        this.charge.material.uniforms.uAge.value = age
        this.charge.material.uniforms.uPower.value = 0.4 + power * 0.55
        this.beamLight.position.set(from.x, 2.1, from.z)
        this.beamLight.intensity = 4 + 14 * power * power
      }
    }
    if (!impact && this.impact) this.beam.clear()
    this.impact = impact

    const burning = game.crucibleSeal
    const mark = strike?.pattern === 'crucible-mark' ? strike : null
    const center = burning?.center ?? mark?.center
    this.seal.visible = !!center
    this.sealLight.intensity = 0
    this.sealEmbers.mesh.visible = false
    for (const flame of this.flames) flame.visible = !!burning
    if (!center) return

    const age = burning ? crucibleTiming.recovery - burning.remaining : mark!.duration - mark!.remaining
    const progress = burning ? Math.min(1, burning.remaining * 4) : age / mark!.duration
    this.seal.position.set(center.x, 0.071, center.z)
    this.seal.material.uniforms.uAge.value = age
    this.seal.material.uniforms.uPower.value = burning ? progress : 0.56 + progress * 0.41
    this.seal.material.uniforms.uImpact.value = Number(!!burning)
    this.sealLight.position.set(center.x, 1.42, center.z)
    if (!burning) {
      this.sealLight.intensity = 4 + progress * 10
      return
    }

    const eruption = Math.exp(-age * 5.6)
    const pulse = Math.exp(-(crucibleTiming.pulse - burning.nextPulse) * 10)
    this.sealLight.intensity = (14 + eruption * 27 + pulse * 15) * progress
    this.sealEmbers.mesh.position.set(center.x, 0.10, center.z)
    this.sealEmbers.update(age + 0.1, progress * (0.8 + eruption + pulse * 0.2), crucibleMarkRadius, true)
    this.flames.forEach((flame, i) => {
      const angle = i * Math.PI / 3 + age * 0.16
      const height = 1.63 + i % 3 * 0.33 + eruption * 2.9 + pulse * 0.42
      flame.position.set(center.x + Math.cos(angle) * 1.42, height * 0.48, center.z + Math.sin(angle) * 1.42)
      flame.quaternion.copy(camera.quaternion)
      flame.scale.set(1.05 + eruption * 0.74, height, 1)
      flame.material.uniforms.uAge.value = age + i * 0.19
      flame.material.uniforms.uPower.value = (0.38 + eruption * 0.52 + pulse * 0.17) * progress
      flame.material.uniforms.uImpact.value = i
    })
  }
}
