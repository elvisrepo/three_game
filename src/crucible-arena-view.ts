import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { crucibleBridge, crucibleChamber, cruciblePiers } from './crucible'

const { halfWidth, back } = crucibleChamber
const front = crucibleBridge.far
const centerZ = (front + back) / 2
const depth = front - back
const box = new RoundedBoxGeometry(1, 1, 1, 1, 0.075)
const leaf = new THREE.CylinderGeometry(0.5, 0.5, 1, 8)
const link = new THREE.TorusGeometry(0.5, 0.1, 4, 10)
const spark = new THREE.OctahedronGeometry(1)
const basaltShelf = new THREE.DodecahedronGeometry(1)

export const grainGLSL = /* glsl */ `
  float stoneHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float stoneNoise(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(stoneHash(cell), stoneHash(cell + vec2(1, 0)), u.x),
      mix(stoneHash(cell + vec2(0, 1)), stoneHash(cell + 1.0), u.x), u.y);
  }
`

export function crucibleStone(color: number, floor = false) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: floor ? 0.76 : 0.92 })
  material.customProgramCacheKey = () => floor ? 'crucible-slab' : 'crucible-cut-stone'
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vForgeStone;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec4 forgePosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        forgePosition = instanceMatrix * forgePosition;
      #endif
      vForgeStone = (modelMatrix * forgePosition).xyz;
    `)
    shader.fragmentShader = 'varying vec3 vForgeStone;\n' + grainGLSL + shader.fragmentShader.replace('#include <color_fragment>', floor ? `
      #include <color_fragment>
      vec2 p = vForgeStone.xz;
      vec2 tile = p / vec2(2.48, 2.16);
      tile.x += mod(floor(tile.y), 2.0) * 0.50;
      vec2 id = floor(tile);
      vec2 uv = fract(tile);
      vec2 edges = min(uv, 1.0 - uv);
      float edge = min(edges.x, edges.y);
      float wear = stoneNoise(p * 8.1) * 0.006;
      float join = smoothstep(0.008, 0.018, edge + wear);
      float bevel = smoothstep(0.0, 0.032, edge) * (1.0 - smoothstep(0.031, 0.059, edge));
      float grain = stoneNoise(p * 3.8) * 0.14 + stoneNoise(p * 25.0) * 0.075;
      float vein = abs(stoneNoise(p * vec2(0.48, 1.5) + stoneNoise(p * 0.94) * 1.9) - 0.48);
      float minerals = exp(-vein * 36.0) * (0.3 + stoneNoise(p * 0.7) * 0.7);
      float polish = 0.62 + 0.30 * stoneHash(id) + grain + minerals * 0.14;
      diffuseColor.rgb *= mix(0.19, polish, join) + bevel * (0.12 + uv.x * 0.22);
    ` : `
      #include <color_fragment>
      vec2 p = vec2(vForgeStone.x + vForgeStone.z * 0.71, vForgeStone.y * 1.48 + vForgeStone.z * 0.44);
      float relief = stoneNoise(p * 2.4);
      float flecks = stoneNoise(p * 34.0);
      float seam = exp(-abs(stoneNoise(p * 1.6 + relief * 1.7) - 0.49) * 25.0);
      diffuseColor.rgb *= 0.78 + relief * 0.24 + flecks * 0.16 - seam * 0.09;
    `)
  }
  return material
}

function flowMaterial(molten: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMolten: { value: Number(molten) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime, uMolten;
      ${grainGLSL}
      void main() {
        vec2 p = vUv * mix(vec2(13.0, 33.0), vec2(11.0, 6.0), uMolten);
        p += uTime * mix(vec2(-0.15, 0.20), vec2(0.13, -0.58), uMolten);
        float drift = stoneNoise(p * 0.42);
        float waves = stoneNoise(p + vec2(drift * 1.4, drift * 3.1));
        float fine = stoneNoise(p * 2.9 + drift);
        float glint = exp(-abs(waves - 0.54) * 24.0) * smoothstep(0.46, 0.85, fine);
        vec3 water = mix(vec3(0.006, 0.021, 0.033), vec3(0.018, 0.081, 0.10), drift);
        water += vec3(0.055, 0.16, 0.17) * glint * 0.52;
        float heat = clamp(waves * 1.35 + fine * 0.11, 0.0, 1.0);
        vec3 fire = mix(vec3(0.11, 0.006, 0.003), vec3(1.0, 0.22, 0.022), heat);
        fire = mix(fire, vec3(1.0, 0.57, 0.13), smoothstep(0.60, 0.88, heat) * 0.74);
        float vignette = smoothstep(0.0, 0.13, vUv.x) * smoothstep(0.0, 0.13, 1.0 - vUv.x);
        gl_FragColor = vec4(mix(water, fire * (0.5 + 0.5 * vignette), uMolten), 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
}

export function cruciblePieces(room: THREE.Group) {
  const pose = new THREE.Object3D()
  const staticPieces = new Map<THREE.BufferGeometry, Map<THREE.Material, THREE.Matrix4[]>>()

  function add(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number,
    width: number, height: number, span: number, yaw = 0, roll = 0) {
    let surfaces = staticPieces.get(geometry)
    if (!surfaces) staticPieces.set(geometry, surfaces = new Map())
    let transforms = surfaces.get(material)
    if (!transforms) surfaces.set(material, transforms = [])
    pose.position.set(x, y, z)
    pose.rotation.set(0, yaw, roll)
    pose.scale.set(width, height, span)
    pose.updateMatrix()
    transforms.push(pose.matrix.clone())
  }

  function finish(castsShadow: (material: THREE.Material) => boolean) {
    for (const [geometry, surfaces] of staticPieces) {
      for (const [material, transforms] of surfaces) {
        const batch = new THREE.InstancedMesh(geometry, material, transforms.length)
        transforms.forEach((transform, index) => batch.setMatrixAt(index, transform))
        batch.castShadow = castsShadow(material)
        batch.receiveShadow = true
        room.add(batch)
      }
    }
  }
  return { add, finish }
}

export function buildCrucibleArena() {
  const room = new THREE.Group()
  room.name = 'Veyr’s forge chamber'
  const dark = crucibleStone(0x282a30)
  const cut = crucibleStone(0x535760)
  const trim = crucibleStone(0x3a4147)
  const bronze = new THREE.MeshStandardMaterial({ color: 0x855036, roughness: 0.59, metalness: 0.42 })
  const blackIron = new THREE.MeshStandardMaterial({ color: 0x333034, roughness: 0.58, metalness: 0.43 })
  const inlay = new THREE.MeshStandardMaterial({ color: 0x84543a, roughness: 0.64, metalness: 0.28 })
  const enamel = new THREE.MeshStandardMaterial({ color: 0x552d26, roughness: 0.62, metalness: 0.24 })
  const hot = new THREE.MeshBasicMaterial({ color: 0xffa356 })
  const water = flowMaterial(false)
  const molten = flowMaterial(true)
  const pose = new THREE.Object3D()
  const lamps: THREE.PointLight[] = []
  const { add, finish } = cruciblePieces(room)

  function ring(radius: number, thickness: number, x: number, z: number, material = inlay, y = 0.019) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(radius - thickness, radius, 96).rotateX(-Math.PI / 2), material)
    mesh.position.set(x, y, z)
    mesh.receiveShadow = true
    room.add(mesh)
  }

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(halfWidth * 2 + 0.08, depth).rotateX(-Math.PI / 2), crucibleStone(0x464c54, true))
  floor.position.z = centerZ
  floor.receiveShadow = true
  room.add(floor)
  add(box, dark, 0, -0.69, centerZ, halfWidth * 2 + 0.28, 1.30, depth + 0.12)
  const channel = new THREE.Mesh(new THREE.PlaneGeometry(halfWidth * 2 + 10, depth + 6).rotateX(-Math.PI / 2), water)
  channel.position.set(0, -1.13, centerZ - 1)
  room.add(channel)

  ring(7.55, 0.095, 0, -3.25)
  ring(7.23, 0.036, 0, -3.25)
  ring(2.24, 0.075, 0, -5.35)
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8
    const length = i % 4 === 0 ? 0.77 : 0.44
    add(box, inlay, Math.sin(angle) * 7.37, 0.011, Math.cos(angle) * 7.37 - 3.25, 0.069, 0.012, length, angle)
    if (i % 2 === 0) add(box, enamel, Math.sin(angle) * 7.83, 0.01, Math.cos(angle) * 7.83 - 3.25, 0.20, 0.018, 0.20, angle + Math.PI / 4)
  }

  for (const side of [-1, 1]) {
    const edge = side * (halfWidth + 0.22)
    add(box, dark, edge, 0.40, centerZ, 0.62, 0.96, depth + 0.6)
    add(box, bronze, edge, 0.91, centerZ, 0.68, 0.085, depth + 0.66)
    add(box, inlay, side * (halfWidth - 0.68), 0.009, centerZ, 0.07, 0.012, depth - 0.6)
    for (let i = 0; i < 13; i++) {
      const z = back + (i + 0.5) * depth / 13
      add(box, i % 3 === 1 ? cut : trim, edge, 0.49, z, 0.70, 0.63, depth / 13 - 0.06)
      add(box, dark, side * (halfWidth + 0.38), -0.63, z, 0.86, 0.54, depth / 13 - 0.04)
    }
    for (let i = 0; i < 12; i++) {
      const z = back - 1.0 + i * 2.56
      const variation = i % 3
      add(basaltShelf, i % 4 === 1 ? trim : dark, side * (halfWidth + 4.35 + variation * 0.28),
        -0.96, z, 1.85 + variation * 0.38, 1.28 + variation * 0.31, 1.86, i * 0.61, side * 0.23)
      add(basaltShelf, dark, side * (halfWidth + 5.27), -1.25, z + 0.72,
        2.0, 0.72, 1.71, i * 0.43, -side * 0.35)
      if (i % 2 === 0) add(basaltShelf, trim, side * (halfWidth + 2.7), -1.05, z + 0.48,
        0.91, 0.42, 0.89, i * 0.61, 0.14)
    }
    // Flush grates and brass seams dress the side lanes without adding obstacles.
    const drainX = side * 11.35
    for (const z of [-11.2, -4.4, 2.4]) {
      add(box, bronze, drainX, 0.008, z, 1.34, 0.016, 2.84)
      add(box, dark, drainX, 0.018, z, 1.12, 0.018, 2.60)
      for (let i = 0; i < 9; i++) {
        add(box, blackIron, drainX, 0.035, z + (i - 4) * 0.265, 1.10, 0.042, 0.11)
        if (i % 2 === 0) add(box, inlay, drainX, 0.034, z + (i - 4) * 0.265, 0.054, 0.047, 0.114)
      }
      for (const end of [-1, 1]) {
        add(box, enamel, drainX, 0.013, z + end * 1.68, 0.24, 0.021, 0.24, Math.PI / 4)
        add(box, inlay, drainX + side * 1.15, 0.012, z + end * 1.48, 1.42, 0.018, 0.044)
      }
    }
    for (const z of [back + 2.75, back + 8.45, back + 14.15, front - 5.2, front - 0.35]) {
      add(box, trim, edge, 0.52, z, 0.94, 1.24, 0.93)
      add(box, blackIron, edge, 1.17, z, 0.71, 0.18, 0.75)
      add(box, hot, edge, 1.52, z, 0.36, 0.43, 0.36)
      add(box, bronze, edge, 1.82, z, 0.68, 0.17, 0.66)
      for (const x of [-0.24, 0.24]) {
        for (const dz of [-0.23, 0.23]) add(box, blackIron, edge + x, 1.52, z + dz, 0.08, 0.57, 0.08)
      }
    }
    const span = halfWidth - crucibleBridge.halfWidth
    for (let i = 0; i < 7; i++) {
      const x = side * (crucibleBridge.halfWidth + (i + 0.5) * span / 7)
      add(box, i % 2 ? cut : trim, x, 0.43, front + 0.18, span / 7 - 0.067, 0.83, 0.69)
    }
    add(box, bronze, side * (crucibleBridge.halfWidth + span / 2), 0.89, front + 0.18, span, 0.085, 0.70)
    add(box, bronze, side * (crucibleBridge.halfWidth + 0.12), 0.69, front - 0.15, 0.34, 1.24, 0.57)
    const lamp = new THREE.PointLight(0xff7f3e, 22, 13)
    lamp.position.set(side * (halfWidth - 1.0), 2.05, centerZ + 1)
    room.add(lamp)
    lamps.push(lamp)
  }

  for (const { x, z, width, depth: base } of cruciblePiers) {
    add(box, dark, x, 0.14, z, width, 0.29, base)
    add(box, trim, x, 0.32, z, width * 0.93, 0.15, base * 0.94)
    add(box, cut, x, 1.14, z, width * 0.80, 1.60, base * 0.79)
    add(box, blackIron, x, 1.07, z, width * 0.88, 0.30, base * 0.88)
    for (const y of [0.47, 1.94]) add(box, bronze, x, y, z, width * 0.87, 0.13, base * 0.88)
    for (const side of [-1, 1]) {
      for (const dz of [-1, 1]) {
        add(box, trim, x + side * width * 0.34, 1.08, z + dz * base * 0.33, 0.22, 1.43, 0.21)
        add(leaf, bronze, x + side * width * 0.35, 1.12, z + dz * base * 0.415, 0.14, 0.14, 0.10, 0, Math.PI / 2)
      }
      add(box, enamel, x, 1.08, z + side * base * 0.453, 0.31, 0.31, 0.055, 0, Math.PI / 4)
    }
    add(box, trim, x, 2.14, z, width * 0.96, 0.33, base * 0.97)
    add(box, bronze, x, 2.32, z, width * 0.91, 0.087, base * 0.90)
    add(box, dark, x, 2.39, z, width * 0.81, 0.10, base * 0.80)
    ring(base * 0.32, 0.049, x, z, bronze, 2.445)
    add(box, enamel, x, 2.451, z, 0.51, 0.018, 0.51, Math.PI / 4)
    add(box, inlay, x, 2.465, z, 0.13, 0.018, 0.51)
    add(box, inlay, x, 2.465, z, 0.51, 0.018, 0.13)
  }

  const furnaceZ = back - 1.83
  add(box, blackIron, 0, -0.55, furnaceZ, 27.4, 1.00, 4.05)
  const trough = new THREE.Mesh(new THREE.PlaneGeometry(24.7, 2.85).rotateX(-Math.PI / 2), molten)
  trough.position.set(0, -0.48, back - 0.86)
  room.add(trough)
  for (let i = -12; i <= 12; i++) add(box, blackIron, i * 0.98, -0.29, back - 0.68, 0.18, 0.22, 2.71)
  for (const z of [back - 1.97, back - 0.14]) add(box, bronze, 0, -0.14, z, 25.7, 0.22, 0.26)
  for (let i = 0; i < 16; i++) {
    const x = -halfWidth + (i + 0.5) * halfWidth / 8
    add(box, i % 3 === 0 ? cut : trim, x, 0.37, back - 0.18, halfWidth / 8 - 0.06, 0.74, 0.54)
  }
  add(box, bronze, 0, 0.77, back - 0.18, halfWidth * 2, 0.09, 0.55)

  for (const x of [-8.65, 0, 8.65]) {
    const aperture = new THREE.Shape()
    aperture.moveTo(-2.39, 0)
    aperture.lineTo(2.39, 0)
    aperture.lineTo(2.39, 1.75)
    aperture.absarc(0, 1.75, 2.39, 0, Math.PI, false)
    aperture.closePath()
    const mouthGeometry = new THREE.ShapeGeometry(aperture)
    const uv = mouthGeometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 2.39) / 4.78, uv.getY(i) / 4.14)
    const mouth = new THREE.Mesh(mouthGeometry, molten)
    mouth.position.set(x, -0.47, furnaceZ - 0.24)
    room.add(mouth)
    for (const side of [-1, 1]) {
      add(box, dark, x + side * 2.71, 0.89, furnaceZ, 0.76, 2.78, 1.5)
      for (const y of [0.04, 0.75, 1.46]) add(box, cut, x + side * 2.67, y, furnaceZ + 0.63, 0.72, 0.61, 0.38)
      add(box, bronze, x + side * 2.73, 1.34, furnaceZ + 0.62, 0.82, 0.14, 0.44)
    }
    for (let i = 0; i < 9; i++) {
      const angle = (i + 0.5) * Math.PI / 9
      const radius = 2.78
      add(box, i % 2 ? trim : cut, x + Math.cos(angle) * radius, 1.28 + Math.sin(angle) * radius, furnaceZ + 0.18,
        0.89, 0.77, 1.29, 0, angle - Math.PI / 2)
    }
    for (let i = -2; i <= 2; i++) {
      const height = 1.60 + Math.sqrt(2.3 ** 2 - (i * 0.76) ** 2)
      add(box, blackIron, x + i * 0.76, -0.43 + height / 2, furnaceZ + 0.17, 0.16, height, 0.20)
    }
    add(box, bronze, x, 0.96, furnaceZ + 0.30, 4.81, 0.13, 0.23)
    for (let i = 0; i < 7; i++) add(link, blackIron, x - 3.4, 4.64 - i * 0.28, furnaceZ + 0.47, 0.25, 0.37, 0.25, i % 2 * Math.PI / 2)
    const lamp = new THREE.PointLight(0xff6b2c, 31, 12)
    lamp.position.set(x, 2.5, back + 0.45)
    room.add(lamp)
    lamps.push(lamp)
  }

  finish(material => material !== hot && material !== inlay && material !== enamel)
  const embers = new THREE.InstancedMesh(spark, hot, 33)
  embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  room.add(embers)

  return {
    room,
    update(time: number) {
      water.uniforms.uTime.value = time
      molten.uniforms.uTime.value = time
      lamps.forEach((lamp, i) => {
        lamp.intensity = (i < 2 ? 22 : 31) * (0.93 + Math.sin(time * (1.9 + i * 0.3) + i * 3.17) * 0.11)
      })
      for (let i = 0; i < embers.count; i++) {
        const phase = (time * (0.21 + (i % 4) * 0.037) + i * 0.618) % 1
        const x = (i % 3 - 1) * 8.65 + Math.sin(i * 2.4 + phase * 2.1) * 2.25
        pose.position.set(x, 0.12 + phase * 4.9, back - 0.93 + phase * 1.7)
        pose.rotation.set(i, phase * 2, i * 0.42)
        pose.scale.setScalar(Math.sin(phase * Math.PI) * (0.024 + i % 5 * 0.011))
        pose.updateMatrix()
        embers.setMatrixAt(i, pose.matrix)
      }
      embers.instanceMatrix.needsUpdate = true
    },
  }
}
