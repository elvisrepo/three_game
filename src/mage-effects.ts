import * as THREE from 'three'
import type { Effect, Game, MageEffectKind } from './game'
import type { MageField } from './mage'

const plane = new THREE.PlaneGeometry(2, 2)
const gem = new THREE.OctahedronGeometry(1)
const trailShape = new THREE.ConeGeometry(1, 1, 12)
trailShape.rotateX(-Math.PI / 2)
trailShape.translate(0, 0, -0.5)

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const circleShader = `
  uniform vec3 shadow;
  uniform vec3 highlight;
  uniform float time;
  uniform float strength;
  uniform float fire;
  varying vec2 vUv;

  float ring(float r, float center, float width) {
    return 1.0 - smoothstep(width * 0.28, width, abs(r - center));
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x + 0.00001);
    float rim = ring(r, 0.975, 0.024) + ring(r, 0.837, 0.013);
    float ticks = step(0.72, cos(a * 24.0)) * (smoothstep(0.85, 0.87, r) - smoothstep(0.916, 0.934, r));
    float glyph = ring(r, 0.49 + 0.17 * cos(a * 6.0 + time * 0.52), 0.027);
    float front = 0.5 + 0.5 * sin(r * 25.0 - time * 7.0 + sin(a * 5.0) * (0.9 + fire * 1.7));
    float flow = pow(front, 3.5) * smoothstep(0.04, 0.28, r) * (1.0 - smoothstep(0.58, 1.0, r));
    float ink = clamp(rim * 0.83 + ticks * 0.77 + glyph * 0.56 + flow * 0.54, 0.0, 1.0);
    vec3 color = mix(shadow, highlight, ink);
    float alpha = (0.16 + ink * 0.77) * strength * (1.0 - smoothstep(0.98, 1.0, r));
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`

const flameShader = `
  uniform float time;
  uniform float strength;
  uniform vec3 base;
  uniform vec3 tip;
  varying vec2 vUv;
  void main() {
    float y = vUv.y;
    float flicker = sin(8.0 * y - time * 13.0) * 0.14 + sin(y * 18.0 - time * 17.0) * 0.067;
    float x = abs(vUv.x * 2.0 - 1.0 + flicker * y);
    float body = (1.0 - smoothstep(0.06, 0.96, x / max(0.06, (1.0 - y) * 0.92)))
      * smoothstep(0.0, 0.23, y) * (1.0 - smoothstep(0.22, 0.97, y));
    float jet = 0.77 + 0.23 * sin(y * 31.0 - time * 16.0 + x * 6.0);
    vec3 color = mix(base, tip, body * jet);
    gl_FragColor = vec4(color, body * jet * strength);
    #include <colorspace_fragment>
  }
`

const palette = {
  arcane: [0x6935ee, 0xf3c9ff],
  frost: [0x1677d9, 0xb7f7ff],
  wildfire: [0xf1300b, 0xffda73],
  blink: [0x563aff, 0xa5faff],
} as const

function shader(fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  })
}

function glow(color: number, opacity: number) {
  return new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
}

function plume(base: number, tip: number) {
  return shader(flameShader, {
    time: { value: 0 }, strength: { value: 0 },
    base: { value: new THREE.Color(base) }, tip: { value: new THREE.Color(tip) },
  })
}

function disk() {
  const mesh = new THREE.Mesh(plane, shader(circleShader, {
    shadow: { value: new THREE.Color() }, highlight: { value: new THREE.Color() },
    fire: { value: 0 }, time: { value: 0 }, strength: { value: 0 },
  }))
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = 0.075
  mesh.renderOrder = 2
  return mesh
}

function paintDisk(mesh: ReturnType<typeof disk>, style: keyof typeof palette, radius: number, time: number, strength: number) {
  const { uniforms } = mesh.material
  uniforms.shadow.value.setHex(palette[style][0])
  uniforms.highlight.value.setHex(palette[style][1])
  uniforms.fire.value = style === 'wildfire' ? 1 : 0
  uniforms.time.value = time
  uniforms.strength.value = strength
  mesh.scale.set(radius, radius, 1)
}

function particles(parent: THREE.Group, count: number) {
  const motes = new THREE.InstancedMesh(gem, glow(0xffffff, 1), count)
  motes.frustumCulled = false
  motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  parent.add(motes)
  return motes
}

const transform = new THREE.Object3D()
function mote(mesh: ReturnType<typeof particles>, index: number, x: number, y: number, z: number, width: number, height: number, tilt: number) {
  transform.position.set(x, y, z)
  transform.scale.set(width, height, width)
  transform.rotation.set(0, index * 2.4, tilt)
  transform.updateMatrix()
  mesh.setMatrixAt(index, transform.matrix)
}

function fieldModel() {
  const group = new THREE.Group()
  const circle = disk()
  group.add(circle)
  const motes = particles(group, 28)
  const columns = new THREE.Group()
  for (let i = 0; i < 9; i++) {
    const pillar = new THREE.Group()
    const material = plume(0xf43f11, 0xffe086)
    for (const angle of [0, Math.PI / 2]) {
      const flame = new THREE.Mesh(plane, material)
      flame.rotation.y = angle
      flame.position.y = 1
      pillar.add(flame)
    }
    columns.add(pillar)
  }
  group.add(columns)
  return { group, circle, motes, columns }
}

function updateField(model: ReturnType<typeof fieldModel>, field: MageField, time: number) {
  const { group, circle, columns, motes } = model
  const fire = field.kind === 'wildfire'
  const age = field.duration - field.remaining
  const fade = Math.min(1, field.remaining / 0.61)
  paintDisk(circle, field.kind, field.radius, time, fade * (0.74 + 0.26 * Math.exp(-age * 5)))
  group.position.set(field.center.x, 0, field.center.z)
  columns.visible = fire
  if (fire) columns.children.forEach((pillar, index) => {
    const angle = index * 2.4
    const distance = field.radius * (0.22 + (index % 5) * 0.16)
    const height = (0.48 + 0.25 * Math.sin(time * 8 + index * 3)) * (fade + 0.7 * Math.exp(-age * 5))
    pillar.position.set(Math.cos(angle) * distance, 0, Math.sin(angle) * distance)
    pillar.scale.set(0.73, height, 0.73)
    const { uniforms } = (pillar.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>).material
    uniforms.time.value = time + index * 0.67
    uniforms.strength.value = fade * 1.22
  })
  motes.material.color.setHex(palette[field.kind][1])
  motes.material.opacity = fade * 0.82
  for (let i = 0; i < motes.count; i++) {
    const angle = i * 2.4 + (fire ? time * 0.22 : 0)
    const lift = (age * (0.84 + i % 3 * 0.18) + i * 0.147) % 1
    const reach = field.radius * (0.32 + i % 9 * 0.075)
    const height = fire ? 0.08 + lift * 1.73 : 0.11
    const sprout = Math.min(1, age * 13 + 0.24)
    const size = fire ? 0.09 * Math.sin(Math.PI * lift) : 0.10 * sprout
    mote(motes, i, Math.cos(angle) * reach, height, Math.sin(angle) * reach, size, fire ? size * 1.8 : sprout * (0.21 + i % 4 * 0.09), i % 2 ? 0.34 : -0.27)
  }
  motes.instanceMatrix.needsUpdate = true
}

function boltModel() {
  const group = new THREE.Group()
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), new THREE.MeshBasicMaterial({ color: 0xfff1ff }))
  const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.37, 1), glow(0xab4dff, 0.48))
  const tails = [new THREE.Mesh(trailShape, glow(0x943dff, 0.42)),
    new THREE.Mesh(trailShape, glow(0xeb92ff, 0.88))]
  const motes = particles(group, 8)
  motes.material.color.setHex(0xe0baff)
  group.add(...tails, halo, core)
  return { group, core, halo, tails, motes }
}

function pulseModel() {
  const group = new THREE.Group()
  const circle = disk()
  const motes = particles(group, 18)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.69, 2.65, 24, 1, true), plume(0x7a43ef, 0xa8faff))
  shaft.position.y = 1.3
  group.add(circle, shaft)
  return { group, circle, motes, shaft }
}

function updatePulse(model: ReturnType<typeof pulseModel>, effect: Effect, time: number, departure = false) {
  const { group, circle, motes, shaft } = model
  const point = departure ? effect.from! : effect.center
  const alpha = effect.life / effect.duration
  const progress = 1 - alpha
  const blink = effect.kind === 'mage-blink'
  const impact = effect.kind === 'bolt-impact'
  const style = blink ? 'blink' : 'arcane'
  group.position.set(point.x, 0, point.z)
  const radius = effect.radius * (0.37 + progress * 0.73)
  circle.visible = !impact
  paintDisk(circle, style, radius, time, alpha * 0.96)
  shaft.visible = blink
  shaft.scale.set(radius, 0.62 + progress * 0.6, radius)
  shaft.material.uniforms.time.value = time
  shaft.material.uniforms.strength.value = alpha * 1.28 * (departure ? 0.8 : 1)
  motes.material.color.setHex(palette[style][1])
  motes.material.opacity = alpha
  for (let i = 0; i < motes.count; i++) {
    const angle = i * 2.4 + progress * (blink ? 1.5 : 0.6)
    const reach = radius * (i % 5 * 0.16 + 0.4)
    const height = (impact ? 1.13 : 0.09) + progress * (blink ? 0.7 + i % 4 * 0.32 : 0.3 + i % 3 * 0.20)
    const size = alpha * (i % 3 === 0 ? 0.095 : 0.055)
    mote(motes, i, Math.cos(angle) * reach, height, Math.sin(angle) * reach, size, size * (blink ? 3.5 : 1.6), 0.26)
  }
  motes.instanceMatrix.needsUpdate = true
}

export function isMageEffect(effect: Effect): effect is Extract<Effect, { kind: MageEffectKind }> {
  return effect.kind === 'arcane-cast' || effect.kind === 'bolt-impact' || effect.kind === 'mage-blink'
}

function pool<T extends { group: THREE.Group }>(parent: THREE.Group, create: () => T) {
  const models: T[] = []
  let active = 0
  return {
    take() {
      if (!models[active]) {
        const model = create()
        models.push(model)
        parent.add(model.group)
      }
      const model = models[active++]
      model.group.visible = true
      return model
    },
    finish() {
      for (let i = active; i < models.length; i++) models[i].group.visible = false
      active = 0
    },
  }
}

export class MageEffects {
  readonly group = new THREE.Group()
  private bolts = pool(this.group, boltModel)
  private fields = pool(this.group, fieldModel)
  private pulses = pool(this.group, pulseModel)

  update(game: Game, time: number) {
    for (const projectile of game.projectiles) {
      if (projectile.kind !== 'arcane') continue
      const { group, core, halo, tails, motes } = this.bolts.take()
      group.position.set(projectile.position.x, 1.13, projectile.position.z)
      group.rotation.y = Math.atan2(projectile.direction.x, projectile.direction.z)
      core.rotation.set(time * 10, time * 9, 0)
      halo.scale.setScalar(0.94 + 0.1 * Math.sin(time * 30))
      const length = Math.max(0.06, Math.min(2.3, game.kit.cleave.range! - projectile.remaining))
      tails[0].scale.set(0.28, 0.28, length)
      tails[1].scale.set(0.10, 0.10, length * 0.85)
      for (let i = 0; i < motes.count; i++) {
        const angle = time * 16 + i * 2.4
        const depth = i / motes.count
        const reach = 0.29 * (1 - depth)
        mote(motes, i, Math.cos(angle) * reach, Math.sin(angle) * reach, -length * depth, 0.042, 0.052, angle)
      }
      motes.instanceMatrix.needsUpdate = true
    }
    for (const field of game.mageFields) updateField(this.fields.take(), field, time)
    for (const effect of game.effects) {
      if (!isMageEffect(effect)) continue
      updatePulse(this.pulses.take(), effect, time)
      if (effect.kind === 'mage-blink' && effect.from) updatePulse(this.pulses.take(), effect, time, true)
    }
    this.bolts.finish()
    this.fields.finish()
    this.pulses.finish()
  }
}
