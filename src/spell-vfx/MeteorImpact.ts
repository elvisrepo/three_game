import * as THREE from 'three'
import { noiseGLSL } from './glslNoise'
import { hash11, saturate } from './handcastMath'

const count = 30
const tau = Math.PI * 2
const floorVertex = `
  varying vec2 vLocal;
  void main() {
    vLocal = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const craterFragment = `
  varying vec2 vLocal;
  uniform float uAge;
  uniform float uFade;
  ${noiseGLSL}
  void main() {
    float r = length(vLocal);
    float a = atan(vLocal.y, vLocal.x + 0.00001);
    float ragged = snoise(vec3(vLocal * 5.7, 7.2)) * 0.13;
    float foot = 1.0 - smoothstep(0.73, 1.03, r + ragged);
    float eruption = exp(-uAge * 5.1);
    float lineA = abs(snoise(vec3(vLocal * 4.6, 12.0)));
    float lineB = abs(snoise(vec3(vLocal * 8.4, 16.0)));
    float seam = min(lineA, lineB + 0.035);
    float plate = snoise(vec3(vLocal * 19.0, 4.2)) * 0.5 + 0.5;
    float fissure = (1.0 - smoothstep(0.018, 0.081, seam)) * foot;
    float ember = smoothstep(0.69, 0.97, plate) * foot * 0.35;
    float wave = exp(-pow((r - uAge * 3.6) * 15.0, 2.0)) * eruption;
    float rim = exp(-pow((r - 0.91 - 0.025 * cos(a * 11.0)) * 15.0, 2.0)) * eruption;
    vec3 ash = mix(vec3(0.017, 0.010, 0.008), vec3(0.081, 0.036, 0.020), plate);
    vec3 gold = vec3(1.0, 0.46, 0.07);
    float heat = (fissure * 0.85 + ember) * (0.32 + 0.68 * exp(-uAge * 0.92));
    vec3 coals = mix(vec3(0.89, 0.10, 0.009), gold, clamp(heat + eruption * 0.28, 0.0, 1.0));
    float intensity = max(fissure * 0.94, eruption * 0.11);
    vec3 color = mix(ash, coals, heat) + gold * (wave + rim * 0.48);
    gl_FragColor = vec4(color, min(1.0, (foot * 0.79 + intensity * 0.25 + wave) * uFade));
    #include <colorspace_fragment>
  }
`

function cloudTexture() {
  const width = 48
  const data = new Uint8Array(width * width * 4)
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const px = (x + 0.5) / width * 2 - 1
      const py = (y + 0.5) / width * 2 - 1
      const f = x * 0.22 + y * 0.28
      const edge = 1 - Math.hypot(px, py) + (Math.sin(f * 4.6) * Math.sin(y * 0.51) + Math.sin(f * 1.36)) * 0.095
      const index = (y * width + x) * 4
      data[index] = data[index + 1] = data[index + 2] = 255
      data[index + 3] = Math.round(saturate(edge) ** 2 * 255)
    }
  }
  const texture = new THREE.DataTexture(data, width, width)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

function createCraterMaterial() {
  const age = { value: 0 }
  const fade = { value: 0 }
  const material = new THREE.ShaderMaterial({
    vertexShader: floorVertex, fragmentShader: craterFragment,
    uniforms: { uAge: age, uFade: fade },
    transparent: true, depthWrite: false,
  })
  return { material, age, fade }
}

export class MeteorImpact {
  private readonly crater: THREE.Mesh
  readonly light = new THREE.PointLight(0xff5b11, 0, 7.0, 2)
  private readonly particles: { sprite: THREE.Sprite; material: THREE.SpriteMaterial; seed: number; smoke: boolean }[] = []
  private readonly start = new THREE.Vector3()
  private readonly end = new THREE.Vector3()
  private readonly tip = new THREE.Vector3()
  private age = 0
  private flight = 0
  private lifetime = 0
  private radius = 0

  constructor(group: THREE.Group, private readonly surface: {
    material: THREE.Material; age: { value: number }; fade: { value: number }
  } = createCraterMaterial()) {
    this.crater = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), surface.material)
    this.crater.rotation.x = -Math.PI / 2
    this.crater.renderOrder = 3
    group.add(this.crater, this.light)
    const texture = cloudTexture()
    for (let i = 0; i < count; i++) {
      const smoke = i % 3 === 0
      const material = new THREE.SpriteMaterial({
        map: texture, transparent: true, depthWrite: false, blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
      })
      const sprite = new THREE.Sprite(material)
      sprite.renderOrder = smoke ? 15 : 16
      group.add(sprite)
      this.particles.push({ sprite, material, seed: hash11(i * 2.73 + 0.55), smoke })
    }
  }

  cast(origin: THREE.Vector3, x: number, z: number, radius: number, flight: number, lifetime: number) {
    this.start.copy(origin).setY(1.35)
    this.end.set(x, 0.4, z)
    this.radius = radius
    this.flight = flight
    this.lifetime = lifetime
    this.age = 0
    this.crater.position.set(x, 0.048, z)
    this.crater.scale.setScalar(radius)
  }

  update(dt: number) {
    this.age += dt
    const progress = saturate(this.age / this.flight)
    const landed = this.age >= this.flight
    const after = Math.max(0, this.age - this.flight)
    const fade = saturate((this.lifetime - this.age) / 0.55)
    this.crater.visible = landed
    this.surface.age.value = after
    this.surface.fade.value = fade
    this.path(progress, this.tip)
    this.light.position.copy(this.tip)
    this.light.position.y = Math.max(0.8, this.tip.y)
    this.light.intensity = landed ? fade * (2 + 24 * Math.exp(-after * 5.4)) : 4 + progress * 8

    this.particles.forEach(({ sprite, material, seed, smoke }, index) => {
      const delay = index / count * 0.30
      const angle = index * 2.39996
      const t = saturate((this.age - delay) / this.flight)
      const puffAge = Math.max(0, after - delay * 1.7)
      const spread = landed ? this.radius * (0.12 + seed * 0.82) * saturate(puffAge * 2.1) : delay * (1 + seed)
      sprite.visible = (landed ? after >= delay * 1.7 && puffAge < (smoke ? 1.9 : 1.15) : this.age >= delay)
      if (!sprite.visible) return
      if (landed) sprite.position.copy(this.end)
      else this.path(t, sprite.position)
      sprite.position.x += Math.cos(angle) * spread
      sprite.position.z += Math.sin(angle) * spread
      const lift = smoke ? puffAge * (1.17 + seed) : Math.max(0, (2.3 + seed * 4) * puffAge - 6.2 * puffAge ** 2)
      sprite.position.y += landed ? lift : Math.sin(angle) * spread * 0.55
      material.color.setHex(smoke ? 0x33221f : seed > 0.57 ? 0xffd38b : 0xff591b)
      material.opacity = landed ? (smoke ? 0.55 : 1.2) * saturate(puffAge * 19) * Math.exp(-puffAge * 2.4) : smoke ? 0.51 : 0.96
      material.rotation = angle + this.age * (seed - 0.5)
      const size = smoke ? 0.69 + puffAge * 1.56 : 0.25 + seed * 0.49 + (landed ? 0.40 * Math.exp(-puffAge * 7) : 0)
      sprite.scale.setScalar(size)
    })
  }

  private path(progress: number, out: THREE.Vector3) {
    out.lerpVectors(this.start, this.end, progress)
    out.y += Math.sin(progress * Math.PI) * 5.15
  }

  clear() {
    this.light.intensity = 0
  }
}
