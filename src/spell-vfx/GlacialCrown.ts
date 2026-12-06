import * as THREE from 'three'
import { createIceCrystalMaterial, createIceFloorMaterial, iceUniforms } from './GlacialMaterials'
import { createShardCrystalGeometry } from './ShardCrystalGeometry'
import { hash11, saturate } from './handcastMath'

type IceMaterial = THREE.Material & { uniforms: Record<string, THREE.IUniform> }
type IceMaterialFactory = (palette: ReturnType<typeof iceUniforms>) => IceMaterial

const count = 42
const tau = Math.PI * 2

/** Glacial Prison's faceted ice and refractive-looking floor form a hollow crown. */
export class GlacialCrown {
  private readonly floor: THREE.Mesh
  private readonly blades: THREE.InstancedMesh
  private readonly floorMaterial: IceMaterial
  private readonly bladeMaterial: IceMaterial
  private readonly bladeData = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2)
  private readonly transform = new THREE.Object3D()
  readonly light = new THREE.PointLight(0x68caff, 0, 5.8, 2)
  private age = 0
  private inner = 0
  private outer = 0
  private duration = 0

  constructor(
    private readonly group: THREE.Group,
    floorMaterial: IceMaterialFactory = createIceFloorMaterial,
    crystalMaterial: IceMaterialFactory = createIceCrystalMaterial,
  ) {
    const palette = iceUniforms()
    palette.uColorDeep.value.setRGB(0.026, 0.14, 0.28)
    palette.uColorIce.value.setRGB(0.39, 0.67, 0.86)
    const disc = new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2)
    this.floorMaterial = floorMaterial(palette)
    this.floor = new THREE.Mesh(disc, this.floorMaterial)
    this.floor.position.y = 0.036
    this.floor.renderOrder = 3

    const crystal = createShardCrystalGeometry({ seed: 8.3, sides: 6, taper: 0.10, roughness: 0.34, bend: 0.16 })
    this.bladeData.setUsage(THREE.DynamicDrawUsage)
    crystal.setAttribute('aData', this.bladeData)
    this.bladeMaterial = crystalMaterial(palette)
    this.bladeMaterial.uniforms.uRim.value = 0.56
    this.blades = new THREE.InstancedMesh(crystal, this.bladeMaterial, count)
    this.blades.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.blades.frustumCulled = false
    this.blades.renderOrder = 4
    this.light.position.y = 0.8
    this.group.add(this.floor, this.blades, this.light)
  }

  cast(x: number, z: number, inner: number, outer: number, duration: number) {
    this.group.position.set(x, 0, z)
    this.age = 0
    this.inner = inner
    this.outer = outer
    this.duration = duration
    const { uniforms } = this.floorMaterial
    uniforms.uRadius.value = outer
    uniforms.uOuter.value = outer + 0.21
    uniforms.uInner.value = inner
    uniforms.uOpacity.value = 0.54
    uniforms.uSeed.value = Math.random() * 16
    this.floor.scale.setScalar(uniforms.uOuter.value)
  }

  update(dt: number) {
    this.age += dt
    const fade = saturate((this.duration - this.age) / 0.45)
    const opening = saturate(this.age / 0.23)
    const floor = this.floorMaterial.uniforms
    floor.uFront.value = this.inner + (floor.uOuter.value - this.inner) * opening
    floor.uFade.value = fade
    floor.uGlowFade.value = 0.45 + 0.39 * Math.exp(-this.age * 3.5)
    this.bladeMaterial.uniforms.uFade.value = fade
    this.light.intensity = fade * (1.5 + 4.5 * Math.exp(-this.age * 8))

    for (let i = 0; i < count; i++) {
      const seed = hash11(i * 3.89 + 0.22)
      const step = i / count
      const ring = this.inner + (this.outer - this.inner) * (0.33 + seed * 0.64)
      const angle = step * tau + (seed - 0.5) * 0.16
      const rise = saturate((this.age - Math.min(step, 1 - step) * 0.46 - seed * 0.08) / 0.21)
      const emerge = 1 - (1 - rise) ** 3
      const height = (0.36 + seed ** 1.85 * 1.17) * emerge
      const width = (0.19 + seed * 0.29) * Math.min(1, emerge * 2)
      this.transform.position.set(Math.sin(angle) * ring, -0.07 - (1 - fade) * height, Math.cos(angle) * ring)
      this.transform.rotation.set(0.18 + seed * 0.32, angle + seed * 0.7, 0.08 - seed * 0.20, 'YXZ')
      this.transform.scale.set(width, height, width)
      this.transform.updateMatrix()
      this.blades.setMatrixAt(i, this.transform.matrix)
      this.bladeData.setXY(i, rise, seed * 10)
    }
    this.bladeData.needsUpdate = this.blades.instanceMatrix.needsUpdate = true
  }

  clear() {
    this.light.intensity = 0
  }
}
