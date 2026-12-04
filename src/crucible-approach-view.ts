import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { crucibleBounds, crucibleBridge, crucibleEntranceCover, crucibleEntranceHalfWidth, crucibleGate } from './crucible'
import { cruciblePieces, crucibleStone, grainGLSL } from './crucible-arena-view'

const { near, far, halfWidth } = crucibleBridge
const bridgeLength = near - far
const bridgeCenter = (near + far) / 2
const riverWidth = 44
const deckWidth = halfWidth * 2
const entranceWidth = crucibleEntranceHalfWidth * 2
const entranceDepth = crucibleBounds.maxZ - near
const entranceZ = near + entranceDepth / 2

const block = new RoundedBoxGeometry(1, 1, 1, 1, 0.07)
const rivet = new THREE.CylinderGeometry(0.5, 0.5, 1, 8)
const tooth = new THREE.ConeGeometry(0.5, 1, 4).rotateZ(Math.PI)
const basalt = new THREE.CylinderGeometry(0.80, 1, 1, 7, 3)
const scree = new THREE.DodecahedronGeometry(1)
const emberShape = new THREE.OctahedronGeometry(1)
const columnPosition = basalt.getAttribute('position')
for (let i = 0; i < columnPosition.count; i++) {
  const x = columnPosition.getX(i), y = columnPosition.getY(i), z = columnPosition.getZ(i)
  const erosion = Math.sin(x * 8.3 + z * 5.7 + y * 7.2)
  columnPosition.setXYZ(i, x * (1 + erosion * 0.11), y + Math.sin(x * 4.7 - z * 6.8) * 0.10, z * (1 + erosion * 0.11))
}
basalt.computeVertexNormals()

function lavaRiver() {
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uBridge: { value: halfWidth }, uWidth: { value: riverWidth } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uBridge, uWidth;
      varying vec2 vUv;
      ${grainGLSL}

      float lavaNoise(vec2 p) {
        return stoneNoise(p) * 0.54 + stoneNoise(p * 2.13 + 8.3) * 0.30 + stoneNoise(p * 4.7 - 5.2) * 0.16;
      }
      vec2 crustCells(vec2 p) {
        vec2 cell = floor(p), f = fract(p);
        float nearest = 10.0, next = 10.0, kind = 0.0;
        for (int y = -1; y <= 1; ++y) {
          for (int x = -1; x <= 1; ++x) {
            vec2 offset = vec2(float(x), float(y));
            vec2 id = cell + offset;
            vec2 seed = vec2(stoneHash(id + 3.4), stoneHash(id + 15.8)) * 0.77 + 0.11;
            vec2 gap = offset + seed - f;
            float d = dot(gap, gap);
            if (d < nearest) {
              next = nearest;
              nearest = d;
              kind = stoneHash(id - 6.7);
            } else {
              next = min(next, d);
            }
          }
        }
        return vec2(sqrt(next) - sqrt(nearest), kind);
      }
      void main() {
        vec2 world = vUv * vec2(uWidth, 14.45);
        float time = uTime;
        float shore = min(vUv.y, 1.0 - vUv.y);
        vec2 stream = world * vec2(0.36, 0.67) - vec2(time * 0.54, 0.0);
        float bend = lavaNoise(stream * 0.45 + vec2(4.0, time * 0.054));
        vec2 flow = stream + vec2(bend * 2.8, bend * 3.6);
        float folds = lavaNoise(flow);
        float streak = exp(-abs(folds - 0.54) * 20.0);
        float scald = smoothstep(0.37, 0.71, lavaNoise(flow * 0.61 - 5.3));
        float shimmer = stoneNoise(flow * 5.8 - vec2(time * 0.76, 0.0));

        vec2 crustFlow = world * vec2(0.55, 0.98) - vec2(time * 0.26, 0.0);
        crustFlow += (lavaNoise(crustFlow * 0.70) - 0.5) * vec2(1.15, 1.25);
        vec2 cells = crustCells(crustFlow);
        float coolBank = 1.0 - smoothstep(0.015, 0.16, shore);
        float islands = lavaNoise(crustFlow * vec2(0.29, 0.38) + vec2(7.2, 2.6));
        float cover = smoothstep(0.40, 0.70, islands + cells.y * 0.26 + coolBank * 0.25);
        float crust = smoothstep(0.014, 0.13, cells.x + (shimmer - 0.5) * 0.05) * cover;
        float hotEdges = exp(-cells.x * 29.0) * cover;
        vec3 melt = mix(vec3(0.34, 0.023, 0.004), vec3(1.0, 0.28, 0.016), scald * 0.82 + shimmer * 0.12);
        melt = mix(melt, vec3(1.0, 0.69, 0.21), clamp(streak * (0.20 + scald * 0.57) + hotEdges * 0.64, 0.0, 1.0));
        vec3 rock = mix(vec3(0.006, 0.007, 0.010), vec3(0.057, 0.019, 0.015), shimmer * 0.76 + scald * 0.19);
        vec3 color = mix(melt, rock, crust);

        float x = abs(world.x - uWidth * 0.5);
        float bridgeShade = 0.50 + 0.50 * smoothstep(uBridge - 0.32, uBridge + 1.6, x);
        float gorgeShade = 1.0 - smoothstep(uWidth * 0.43, uWidth * 0.5, x) * 0.50;
        gl_FragColor = vec4(color * bridgeShade * gorgeShade, 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
  const river = new THREE.Mesh(new THREE.PlaneGeometry(riverWidth, bridgeLength + 0.45).rotateX(-Math.PI / 2), material)
  river.name = 'Molten river and drifting basalt crust'
  river.position.set(0, -1.08, bridgeCenter)
  return river
}

export function buildCrucibleApproach() {
  const room = new THREE.Group()
  room.name = 'Crucible entrance and lava bridge'
  const { add, finish } = cruciblePieces(room)
  const stone = crucibleStone(0x41474f)
  const dark = crucibleStone(0x262b34)
  const rock = crucibleStone(0x3a3a44)
  const iron = new THREE.MeshStandardMaterial({ color: 0x393940, roughness: 0.61, metalness: 0.42 })
  const bronze = new THREE.MeshStandardMaterial({ color: 0x865439, roughness: 0.56, metalness: 0.46 })
  const inlay = new THREE.MeshStandardMaterial({ color: 0x754831, roughness: 0.70, metalness: 0.31 })
  const deck = crucibleStone(0x4b5058)
  const glow = new THREE.MeshStandardMaterial({ color: 0xa44015, emissive: 0xff5b1d, emissiveIntensity: 1.7, roughness: 0.52 })
  const spark = new THREE.MeshBasicMaterial({ color: 0xffad58 })
  const lamps: { light: THREE.PointLight, energy: number }[] = []
  const river = lavaRiver()
  room.add(river)

  function lamp(x: number, y: number, z: number, energy: number, range: number) {
    const light = new THREE.PointLight(0xff7336, energy, range)
    light.position.set(x, y, z)
    room.add(light)
    lamps.push({ light, energy })
  }

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(entranceWidth, entranceDepth).rotateX(-Math.PI / 2),
    crucibleStone(0x464a53, true))
  floor.position.z = entranceZ
  floor.receiveShadow = true
  room.add(floor)
  add(block, dark, 0, -0.69, entranceZ, entranceWidth + 0.25, 1.34, entranceDepth + 0.12)

  add(block, dark, 0, -0.54, bridgeCenter, deckWidth, 1.03, bridgeLength + 0.1)
  const plateLength = bridgeLength / 10
  for (let i = 0; i < 10; i++) {
    const z = far + (i + 0.5) * plateLength
    add(block, i % 4 === 1 ? stone : deck, 0, -0.075, z, deckWidth - 0.18, 0.15, plateLength - 0.048)
    add(block, iron, 0, 0.008, z + plateLength / 2 - 0.088, deckWidth - 0.5, 0.019, 0.082)
  }
  for (const z of [far + 1.35, bridgeCenter, near - 1.35]) {
    add(block, dark, 0, -0.84, z, deckWidth + 0.28, 0.35, 0.76)
    add(block, iron, 0, -0.50, z, deckWidth + 0.31, 0.17, 0.64)
  }

  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const z = far - 0.5 + i * 1.64
      const stagger = Math.sin(i * 2.43 + side)
      const height = 1.32 + (i * 9 % 7) * 0.46
      const shoulder = side * (21.15 + stagger * 0.89)
      add(basalt, i % 3 === 1 ? rock : dark, shoulder, -1.28 + height * 0.27, z,
        1.74 + i % 3 * 0.36, height, 1.32 + i % 3 * 0.22, i * 0.83, side * stagger * 0.13)
      add(basalt, i % 3 === 0 ? stone : rock, shoulder + side * 1.75, -1.15 + height * 0.41, z + 0.62,
        1.67, height * 1.35, 1.37, i * 0.71, side * 0.12)
      add(scree, dark, shoulder - side * 1.26, -1.11, z - 0.35, 1.38, 0.47, 1.28, i * 0.77, 0.14)
      add(basalt, rock, shoulder - side * 1.65, -1.02, z + 0.58, 0.72, height * 0.57, 0.86, i * 0.54, side * 0.21)
    }
    for (let i = 0; i < 8; i++) {
      const z = near + 0.35 + i * 2.28
      const x = side * (crucibleEntranceHalfWidth + 2.08 + Math.sin(i * 1.98 + side) * 0.42)
      const height = 1.35 + i % 3 * 0.67
      add(basalt, i % 2 ? dark : rock, x, -1.36 + height * 0.28, z, 1.88, height, 1.66, i * 0.94, side * 0.11)
      add(scree, dark, x - side * 0.87, -1.18, z + 0.70, 1.36, 0.54, 1.86, i * 0.42, 0.26)
      add(basalt, i % 2 ? rock : dark, x + side * 1.1, -1.35, z - 0.68,
        0.91 + i % 3 * 0.16, height * 1.1, 0.95, i * 0.55, side * 0.32)
    }

    const rail = side * (halfWidth - 0.065)
    add(block, iron, rail, 0.24, bridgeCenter, 0.24, 0.48, bridgeLength)
    add(block, bronze, rail, 0.51, bridgeCenter, 0.26, 0.085, bridgeLength)
    add(block, iron, side * (halfWidth + 0.08), -0.36, bridgeCenter, 0.31, 0.34, bridgeLength)
    add(block, inlay, side * (halfWidth - 0.39), 0.009, bridgeCenter, 0.058, 0.013, bridgeLength - 0.13)
    for (let i = 0; i < 10; i++) {
      const z = far + (i + 0.5) * plateLength
      add(rivet, bronze, side * (halfWidth - 0.58), 0.029, z, 0.125, 0.046, 0.125)
      if (i % 3 !== 0) continue
      add(block, stone, rail, 0.56, z, 0.43, 1.16, 0.57)
      add(block, glow, rail, 1.15, z, 0.27, 0.13, 0.36)
      add(block, bronze, rail, 1.24, z, 0.37, 0.10, 0.47)
    }

    const edge = side * (crucibleEntranceHalfWidth + 0.22)
    add(block, dark, edge, 0.38, entranceZ, 0.59, 0.91, entranceDepth)
    add(block, bronze, edge, 0.9, entranceZ, 0.67, 0.085, entranceDepth)
    for (let i = 0; i < 8; i++) {
      const z = near + (i + 0.5) * entranceDepth / 8
      add(block, i % 2 ? stone : dark, edge, 0.45, z, 0.68, 0.65, entranceDepth / 8 - 0.064)
      add(block, stone, side * (crucibleEntranceHalfWidth + 0.45), -0.63, z, 0.86, 0.62, entranceDepth / 8 - 0.06)
    }
    for (const z of [near + 2.0, entranceZ, crucibleBounds.maxZ - 1.7]) {
      add(block, dark, edge, 0.68, z, 1.13, 1.39, 1.12)
      add(block, stone, edge, 1.49, z, 0.81, 0.27, 0.86)
      add(block, iron, edge, 1.86, z, 0.54, 0.58, 0.59)
      add(block, glow, edge - side * 0.30, 1.86, z, 0.085, 0.35, 0.33)
      add(block, bronze, edge, 2.19, z, 0.71, 0.14, 0.76)
    }

    const bankWidth = crucibleEntranceHalfWidth - halfWidth
    const bankX = side * (halfWidth + bankWidth / 2)
    add(block, dark, bankX, 0.28, near, bankWidth, 0.62, 0.61)
    add(block, bronze, bankX, 0.65, near, bankWidth, 0.10, 0.67)
    for (let i = 0; i < 7; i++) {
      const x = side * (halfWidth + (i + 0.5) * bankWidth / 7)
      add(block, stone, x, 0.34, near + 0.09, bankWidth / 7 - 0.07, 0.54, 0.57)
    }
    add(block, dark, side * 7.9, 0.36, crucibleBounds.maxZ + 0.18, 10.25, 0.80, 0.57)
    add(block, bronze, side * 7.9, 0.81, crucibleBounds.maxZ + 0.18, 10.28, 0.081, 0.61)
    add(block, inlay, side * 2.31, 0.011, entranceZ, 0.066, 0.022, entranceDepth - 0.38)
    for (const z of [28.3, 33.3, 37.2]) {
      add(block, inlay, side * 2.31, 0.014, z, 0.18, 0.024, 0.18, Math.PI / 4)
      add(block, iron, side * 9.65, 0.009, z, 1.20, 0.022, 1.64)
      for (let i = 0; i < 5; i++) {
        add(block, bronze, side * 9.65, 0.027, z + (i - 2) * 0.25, 1.1, 0.045, 0.05)
      }
    }
    lamp(side * 6.0, 0.8, near - 1.75, 45, 10)
  }

  for (const { x, z, width, depth } of crucibleEntranceCover) {
    add(block, dark, x, 0.18, z, width, 0.36, depth)
    add(block, stone, x, 0.79, z, width * 0.86, 1.12, depth * 0.83)
    add(block, bronze, x, 1.32, z, width * 0.94, 0.18, depth * 0.92)
    add(block, iron, x, 1.44, z, width * 0.88, 0.15, depth * 0.85)
    add(block, glow, x, 1.52, z, width * 0.62, 0.075, depth * 0.58)
    for (let i = -3; i <= 3; i++) add(block, iron, x + i * width * 0.11, 1.58, z, 0.10, 0.12, depth * 0.71)
    for (const side of [-1, 1]) {
      add(block, bronze, x, 1.65, z + side * depth * 0.33, width * 0.82, 0.12, 0.22)
      add(block, inlay, x + side * width * 0.35, 0.76, z + depth * 0.437, 0.24, 0.57, 0.13)
    }
    lamp(x, 1.74, z, 18, 6.5)
  }

  const gate = new THREE.Group()
  gate.name = 'CrucibleGate'
  gate.position.z = crucibleGate.z
  room.add(gate)
  const gatePieces = cruciblePieces(gate)
  for (let i = -6; i <= 6; i++) {
    const x = i * 0.39
    gatePieces.add(block, iron, x, 1.62, 0, 0.19, 3.04, 0.29)
    gatePieces.add(tooth, bronze, x, 0.12, 0, 0.24, 0.29, 0.28)
    for (const y of [0.83, 2.63]) gatePieces.add(rivet, bronze, x, y, 0.205, 0.13, 0.085, 0.13, 0, Math.PI / 2)
  }
  for (const y of [0.83, 2.63]) gatePieces.add(block, bronze, 0, y, 0.08, crucibleGate.width, 0.22, 0.30)
  gatePieces.finish(() => true)
  for (const side of [-1, 1]) {
    const x = side * (halfWidth + 0.36)
    add(block, dark, x, 0.32, near, 1.17, 0.64, 1.60)
    for (let i = 0; i < 5; i++) add(block, i % 2 ? dark : stone, x, 0.86 + i * 0.69, near, 0.94, 0.67, 1.27)
    add(block, bronze, x, 4.18, near, 1.07, 0.18, 1.43)
    add(block, iron, x, 2.69, near + 0.68, 0.54, 0.96, 0.23)
    add(block, glow, x, 2.69, near + 0.82, 0.25, 0.51, 0.065)
    add(block, iron, x - side * 0.42, 2.18, near, 0.19, 4.28, 0.53)
  }
  add(block, dark, 0, 4.48, near, deckWidth + 1.92, 0.77, 1.43)
  add(block, bronze, 0, 4.14, near + 0.29, deckWidth + 1.99, 0.15, 0.97)
  add(block, stone, 0, 4.93, near, deckWidth + 1.77, 0.24, 1.35)
  add(block, bronze, 0, 4.59, near + 0.74, 0.55, 0.55, 0.15, 0, Math.PI / 4)
  add(block, glow, 0, 4.59, near + 0.84, 0.27, 0.27, 0.06, 0, Math.PI / 4)
  finish(material => material !== inlay && material !== glow)

  const embers = new THREE.InstancedMesh(emberShape, spark, 52)
  embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  embers.frustumCulled = false
  room.add(embers)
  const pose = new THREE.Object3D()

  return {
    room,
    update(time: number) {
      river.material.uniforms.uTime.value = time
      glow.emissiveIntensity = 1.48 + 0.24 * Math.sin(time * 5.8) + 0.11 * Math.cos(time * 10.3)
      lamps.forEach(({ light, energy }, index) => {
        light.intensity = energy * (0.90 + Math.sin(time * (2.1 + index * 0.69) + index) * 0.13)
      })
      for (let i = 0; i < embers.count; i++) {
        const side = i % 2 ? -1 : 1
        const phase = (time * (0.26 + i % 6 * 0.039) + i * 0.381966) % 1
        const x = side * (halfWidth + 0.84 + (i * 0.65398 % 1) * 15.9)
        const z = far + 0.45 + (i * 0.45837 % 1) * (bridgeLength - 1.1)
        pose.position.set(x + phase * 0.62, -0.98 + phase * (1.2 + i % 4 * 0.61), z + Math.sin(i + phase * 3.2) * 0.38)
        pose.rotation.set(i, i * 0.38 + phase * 2, phase * 2)
        pose.scale.setScalar(Math.sin(phase * Math.PI) * (0.023 + i % 4 * 0.009))
        pose.scale.y *= 1.8
        pose.updateMatrix()
        embers.setMatrixAt(i, pose.matrix)
      }
      embers.instanceMatrix.needsUpdate = true
    },
  }
}
