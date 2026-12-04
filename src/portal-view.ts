import * as THREE from 'three'
import { cityPortal } from './world'

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const portalFragment = `
  uniform float time;
  varying vec2 vUv;
  void main() {
    vec2 p = 2.0 * vUv - 1.0;
    float r = length(p);
    float swirl = sin(16.0 * r - time * 2.6 + 3.0 * p.x + 2.0 * cos(p.y * 4.0));
    float crest = smoothstep(0.55, 0.94, r) * (1.0 - smoothstep(0.94, 1.0, r));
    float veins = pow(0.5 + 0.5 * swirl, 4.0) * (1.0 - smoothstep(0.45, 1.0, r));
    vec3 color = mix(vec3(0.075, 0.30, 0.85), vec3(0.22, 0.94, 1.0), crest + 0.2 * veins);
    gl_FragColor = vec4(color, (0.17 + crest * 0.50 + veins * 0.12) * (1.0 - smoothstep(0.98, 1.0, r)));
    #include <colorspace_fragment>
  }
`

const shaftFragment = `
  uniform float time;
  varying vec2 vUv;
  void main() {
    float bars = pow(0.5 + 0.5 * sin(vUv.x * 94.2478 + sin(vUv.x * 25.1327) * 2.0 - time * 0.85), 5.0);
    float streak = 0.80 + 0.2 * sin(vUv.y * 11.0 - time * 1.8 + vUv.x * 18.8496);
    float fade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.48, 1.0, vUv.y));
    gl_FragColor = vec4(0.18, 0.62, 1.0, bars * streak * fade * 0.37);
    #include <colorspace_fragment>
  }
`

export function buildPortal(position = cityPortal, name = 'City portal') {
  const group = new THREE.Group()
  group.name = name
  group.position.set(position.x, 0, position.z)

  const arch = new THREE.Mesh(new THREE.TorusGeometry(1.37, 0.24, 14, 64),
    new THREE.MeshStandardMaterial({ color: 0x3c9fff, emissive: 0x1d74df, emissiveIntensity: 1.15, roughness: 0.37 }))
  arch.position.y = 1.66
  group.add(arch)

  // The open center, shafts, and surface glyphs use additive glow without a scene-wide bloom pass.
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.07, 10, 64),
    new THREE.MeshBasicMaterial({ color: 0x53e2ff, transparent: true, opacity: 0.81,
      blending: THREE.AdditiveBlending, depthWrite: false }))
  halo.position.set(0, 1.66, 0.115)
  halo.renderOrder = 7
  group.add(halo)
  const animated = (fragmentShader: string) => new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { time: { value: 0 } },
    transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  const disk = new THREE.Mesh(new THREE.CircleGeometry(1.18, 48), animated(portalFragment))
  disk.position.set(0, 1.66, 0.018)
  disk.renderOrder = 6
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.08, 4.45, 32, 1, true), animated(shaftFragment))
  shaft.position.y = 2.225
  shaft.renderOrder = 5
  group.add(disk, shaft)

  const glyphs = new THREE.Group()
  glyphs.position.y = 0.025
  const ink = new THREE.MeshBasicMaterial({
    color: 0x5baaff, opacity: 0.8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  for (const [radius, width] of [[1.92, 0.04], [1.75, 0.028], [1.45, 0.044], [1.05, 0.026]]) {
    const line = new THREE.Mesh(new THREE.RingGeometry(radius - width, radius, 64), ink)
    line.rotation.x = -Math.PI / 2
    glyphs.add(line)
  }
  const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), ink, 30)
  const mark = new THREE.Object3D()
  for (let i = 0; i < ticks.count; i++) {
    const angle = Math.PI * 2 * i / ticks.count
    mark.position.set(Math.sin(angle) * 1.62, 0, Math.cos(angle) * 1.62)
    mark.scale.set(i % 5 === 0 ? 0.09 : 0.047, 0.008, i % 5 === 0 ? 0.26 : 0.15)
    mark.rotation.y = angle
    mark.updateMatrix()
    ticks.setMatrixAt(i, mark.matrix)
  }
  glyphs.add(ticks)
  const symbol = new THREE.Mesh(new THREE.RingGeometry(0.70, 0.76, 3), ink)
  symbol.rotation.x = -Math.PI / 2
  symbol.position.y = 0.006
  group.add(glyphs, symbol)

  const moteMaterial = new THREE.MeshBasicMaterial({ color: 0xc6eeff, transparent: true, opacity: 0.72,
    blending: THREE.AdditiveBlending, depthWrite: false })
  const moteGeometry = new THREE.OctahedronGeometry(1)
  const motes = new THREE.InstancedMesh(moteGeometry, moteMaterial, 10)
  motes.frustumCulled = false
  motes.renderOrder = 7
  group.add(motes)

  const light = new THREE.PointLight(0x48a8ff, 12, 5.4, 2)
  light.position.set(0, 1.65, 0.20)
  group.add(light)

  // Pickable volume for the ring and floor glyph. Its material is hidden from the renderer.
  const invisible = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
  const ringHit = new THREE.Mesh(new THREE.CircleGeometry(1.62, 36), invisible)
  ringHit.position.set(0, 1.66, 0.10)
  const sigilHit = new THREE.Mesh(new THREE.CircleGeometry(1.94, 36), invisible)
  sigilHit.rotation.x = -Math.PI / 2
  sigilHit.position.y = 0.028
  const hit = new THREE.Group()
  hit.add(ringHit, sigilHit)
  group.add(hit)

  return {
    group, hit,
    update(time: number) {
      disk.material.uniforms.time.value = time
      shaft.material.uniforms.time.value = time
      glyphs.rotation.y = time * 0.12
      light.intensity = 12 + Math.sin(time * 2.2) * 1.7
      for (let i = 0; i < motes.count; i++) {
        const t = (time * 0.44 + i * 0.28) % 1
        const angle = i * 2.39996 + time * 0.62
        const radius = 0.62 + (i % 4) * 0.14
        mark.position.set(Math.cos(angle) * radius, 0.11 + t * 3.55, Math.sin(angle) * radius)
        mark.rotation.set(0, angle, 0)
        const size = Math.sin(Math.PI * t) * (0.042 + (i % 3) * 0.012)
        mark.scale.set(size, size * 2.1, size)
        mark.updateMatrix()
        motes.setMatrixAt(i, mark.matrix)
      }
      motes.instanceMatrix.needsUpdate = true
    },
  }
}
