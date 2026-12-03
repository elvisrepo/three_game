import * as THREE from 'three'
import { buildCourtyard } from './courtyard'
import { cruciblePiers } from './crucible'
import { cityObstacles, dungeonObstacles, fieldObstacles, type DungeonRoom } from './world'

const solid = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 })
const masonry = solid(0x717c7e)
const teal = solid(0x345754)
const slate = solid(0x38484c)
const timber = solid(0x69513e)
const moss = solid(0x536744)
const hedge = solid(0x405739)
const pathStone = solid(0x8a8c6d)
const torch = new THREE.MeshBasicMaterial({ color: 0xffb768 })
const cube = new THREE.BoxGeometry(1, 1, 1)
const cone = new THREE.ConeGeometry(1, 1, 5)
const boulder = new THREE.IcosahedronGeometry(1, 0)

function piece(group: THREE.Group, shape: THREE.BufferGeometry, surface: THREE.Material,
  x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
  const mesh = new THREE.Mesh(shape, surface)
  mesh.position.set(x, y, z)
  mesh.scale.set(w, h, d)
  mesh.rotation.y = yaw
  mesh.castShadow = h > 0.19
  mesh.receiveShadow = true
  group.add(mesh)
}

export function buildCity() {
  const city = buildCourtyard(cityObstacles)
  const room = city.room
  for (const [index, { x, z, width, depth }] of cityObstacles.slice(0, 2).entries()) {
    piece(room, cube, masonry, x, 1.39, z, width * 0.91, 1.17, depth * 0.9)
    const roof = new THREE.ConeGeometry(1, 1, 4)
    piece(room, roof, index === 0 ? teal : slate, x, 2.45, z, width * 0.73, 1.18, depth * 0.73, Math.PI / 4)
    piece(room, cube, timber, x, 0.8, z + depth * 0.46, 0.73, 1.58, 0.11)
    for (const sign of [-1, 1]) {
      piece(room, cube, timber, x + sign * width * 0.3, 1.36, z + depth * 0.46, 0.51, 0.58, 0.12)
      piece(room, cube, torch, x + sign * width * 0.3, 1.36, z + depth * 0.49, 0.33, 0.39, 0.08)
    }
  }
  for (const [x, z] of [[-8.9, 1.3], [8.8, 5.0], [-2.3, -8.75], [2.3, -8.75]]) {
    piece(room, cube, slate, x, 0.82, z, 0.27, 1.64, 0.27)
    piece(room, cube, torch, x, 1.78, z, 0.31, 0.31, 0.31)
    piece(room, cube, slate, x, 2.0, z, 0.52, 0.14, 0.52)
  }
  return city
}

export function buildField() {
  const room = new THREE.Group()
  const turf = [0x596a43, 0x60724b, 0x687451, 0x536547, 0x586a4c].map(solid)
  const tracks = [0x8b8064, 0x827a63, 0x80775a].map(solid)
  const loam = solid(0x3a4936)
  piece(room, cube, loam, 0, -0.49, 0, 27.0, 0.86, 20.8)
  const transforms = new Map<THREE.Material, THREE.Matrix4[]>()
  for (let x = -12; x <= 12; x += 2) {
    for (let z = -9; z <= 9; z += 2) {
      const tile = Math.abs(x) <= 0.5 && z >= -3 ? tracks[Math.abs(z * 7) % tracks.length]
        : turf[Math.abs(x * 13 + z * 17 + x * z) % turf.length]
      const list = transforms.get(tile) ?? []
      list.push(new THREE.Matrix4().makeTranslation(x, -0.035, z))
      transforms.set(tile, list)
    }
  }
  const tileGeometry = new THREE.BoxGeometry(2, 0.07, 2)
  for (const [surface, matrices] of transforms) {
    const tiles = new THREE.InstancedMesh(tileGeometry, surface, matrices.length)
    matrices.forEach((matrix, index) => tiles.setMatrixAt(index, matrix))
    tiles.receiveShadow = true
    room.add(tiles)
  }
  for (const { x, z, width, depth } of fieldObstacles) {
    piece(room, boulder, slate, x, 0.5, z, width * 0.49, 0.68, depth * 0.49, 0.2)
    piece(room, boulder, moss, x - width * 0.19, 0.52, z + depth * 0.14, width * 0.33, 0.57, depth * 0.36, 0.5)
  }
  for (const edge of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const x = edge * (13.02 + (i % 2) * 0.29)
      const z = -9.3 + i * 2.55
      piece(room, cube, timber, x, 0.48, z, 0.31, 1.25, 0.31, i * 0.3)
      piece(room, cone, i % 2 ? hedge : moss, x, 1.46, z, 0.60 + i % 3 * 0.08, 2.02, 0.74, i)
    }
  }
  for (const [x, z] of [[-6.6, 3.8], [7.3, -1.1], [-2.9, -7.1]]) {
    for (let i = 0; i < 7; i++) {
      const angle = i / 7 * Math.PI * 2
      piece(room, boulder, pathStone, x + Math.cos(angle) * 0.53, 0.025,
        z + Math.sin(angle) * 0.53, 0.17, 0.065, 0.13, angle)
    }
    piece(room, cube, timber, x, 0.023, z, 0.67, 0.042, 0.24, 0.62)
    piece(room, boulder, torch, x, 0.12, z, 0.105, 0.15, 0.10)
  }
  for (const x of [-1.55, 1.55]) {
    piece(room, cube, timber, x, 0.58, 8.82, 0.22, 1.16, 0.22)
    piece(room, cube, torch, x, 1.19, 8.82, 0.17, 0.20, 0.17)
  }
  return { room, update() {} }
}

export function buildDungeon(zone: DungeonRoom) {
  const room = buildCourtyard(dungeonObstacles[zone])
  const furnace = zone === 'intake' || zone === 'furnace' || zone === 'heroic'
  const bronze = solid(zone === 'heroic' ? 0xad4e35 : furnace ? 0x9a5c39 : 0x846845)
  const jade = new THREE.MeshBasicMaterial({ color: zone === 'heroic' ? 0xff793f : furnace ? 0xe69a61 : 0x78b998 })
  for (const side of [-1, 1]) {
    const x = side * (zone === 'guardian' ? 10.15 : 9.65)
    for (const z of [-6.3, 0, 5.6]) {
      piece(room.room, cube, slate, x, 0.038, z, 2.1, 0.067, 0.65)
      for (let i = -4; i <= 4; i++) piece(room.room, cube, bronze, x + i * 0.2, 0.079, z, 0.055, 0.061, 0.58)
    }
    for (const z of [-8.5, -3.75, 1, 5.75]) {
      piece(room.room, cube, bronze, 12.3 * side, 1.35, z, 0.19, 0.38, 0.24)
      piece(room.room, boulder, jade, 12.28 * side, 1.59, z, 0.19, 0.28, 0.20)
    }
  }
  if (zone === 'cistern') {
    const { x, z, width, depth } = dungeonObstacles.cistern[0]
    const drainZ = z + depth / 2 + 0.25
    // A flush grate marks the near side of the cover while the opposite lane stays open.
    piece(room.room, cube, slate, x, 0.007, drainZ, width, 0.014, 0.45)
    for (let bar = -7; bar <= 7; bar++) {
      piece(room.room, cube, bronze, x + bar * 0.22, 0.017, drainZ, 0.058, 0.012, 0.39)
    }
  }
  if (zone === 'guardian') {
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.35, 2.41, 48), bronze)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(0, 0.013, -3.8)
    room.room.add(ring)
  }
  if (furnace) {
    const flue = new THREE.CylinderGeometry(0.22, 0.35, 1, 8)
    for (const side of [-1, 1]) {
      const x = side * 11.65
      for (const z of [-6.4, 0, 6.4]) {
        piece(room.room, flue, bronze, x, 0.41, z, 1.35, 0.78, 1.35)
        piece(room.room, boulder, jade, x, 0.94, z, 0.21, 0.26, 0.21)
      }
      for (const x of [1.9, 5.7, 9.5]) {
        piece(room.room, cube, bronze, side * x, 0.012, -9.14, 2.9, 0.02, 0.36)
        piece(room.room, cube, bronze, side * x, 0.012, 9.14, 2.9, 0.02, 0.36)
      }
    }
  }
  if (zone === 'emberhall' || zone === 'roost') {
    const obsidian = solid(0x443336)
    const ash = solid(0x7b6258)
    const lava = new THREE.MeshBasicMaterial({ color: 0x963b2a })
    const ember = new THREE.MeshBasicMaterial({ color: 0xffa459 })
    for (const side of [-1, 1]) {
      piece(room.room, cube, lava, side * 14.0, -0.93, -0.45, 0.87, 0.029, 21.2)
      for (const z of [-7.75, -3.25, 1.8, 6.65]) {
        piece(room.room, boulder, obsidian, side * 13.15, 0.70, z, 0.62, 1.3, 0.63, z)
        piece(room.room, boulder, ember, side * 12.82, 1.28, z - 0.2, 0.15, 0.42, 0.16, z)
        piece(room.room, boulder, lava, side * 13.12, 1.22, z + 0.22, 0.24, 0.52, 0.15, z)
      }
    }
    for (const { x, z, width, depth } of dungeonObstacles[zone]) {
      piece(room.room, boulder, obsidian, x, 0.98, z, width * 0.43, 0.86, depth * 0.43, z)
      piece(room.room, boulder, ash, x + width * 0.09, 1.22, z + depth * 0.12, width * 0.29, 0.75, depth * 0.26, x)
    }
    if (zone === 'roost') {
      const seal = new THREE.Mesh(new THREE.RingGeometry(2.74, 2.82, 48), ash)
      seal.rotation.x = -Math.PI / 2
      seal.position.set(0, 0.012, -3.45)
      room.room.add(seal)
    }
  }
  return room
}

export function buildCrucible() {
  const room = new THREE.Group()
  const basalt = solid(0x35383f)
  const darkStone = solid(0x20242c)
  const walkway = solid(0x4c4e55)
  const joints = solid(0x252833)
  const bronze = solid(0x8a5641)
  const water = new THREE.MeshStandardMaterial({ color: 0x164852, roughness: 0.31, metalness: 0.17 })
  const heat = new THREE.MeshStandardMaterial({ color: 0x842b12, emissive: 0xee4210, emissiveIntensity: 0.72 })
  const forge = new THREE.MeshBasicMaterial({ color: 0xffad51 })
  const ripples = new THREE.MeshBasicMaterial({ color: 0x76bdba, transparent: true, opacity: 0.19 })
  const waterStreaks: THREE.Object3D[] = []

  piece(room, cube, darkStone, 0, -1.5, 0, 33, 0.42, 26)
  piece(room, cube, water, 0, -1.16, 0, 32.5, 0.08, 25.5)
  piece(room, cube, darkStone, 0, -0.55, 0, 26.2, 1.12, 20.2)
  for (let row = -4; row <= 4; row++) {
    for (let column = -5; column <= 5; column++) {
      piece(room, cube, (row * row + 3 * column * column) % 5 === 0 ? walkway : basalt,
        column * 2.36, -0.041, row * 2.24, 2.32, 0.084, 2.20)
    }
  }
  const inlay = new THREE.Mesh(new THREE.RingGeometry(5.85, 5.98, 64), bronze)
  inlay.rotation.x = -Math.PI / 2
  inlay.position.set(0, 0.017, -2.55)
  room.add(inlay)
  const innerSeal = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.60, 48), bronze)
  innerSeal.rotation.x = -Math.PI / 2
  innerSeal.position.set(0, 0.018, -5.35)
  room.add(innerSeal)
  for (let i = 0; i < 12; i++) {
    const angle = i / 12 * Math.PI * 2
    piece(room, cube, bronze, Math.sin(angle) * 6.17, 0.018, Math.cos(angle) * 6.17 - 2.55, 0.13, 0.026, 0.35, angle)
  }

  for (const side of [-1, 1]) {
    piece(room, cube, joints, side * 12.94, 0.21, 0, 0.48, 0.46, 20.08)
    piece(room, cube, bronze, side * 12.94, 0.47, 0, 0.55, 0.10, 20.1)
    for (let i = 0; i < 10; i++) {
      const z = -9.6 + i * 2.12
      piece(room, cube, ripples, side * (14.1 + (i % 3) * 0.55), -1.1, z, 0.028, 0.014, 0.7 + i % 4 * 0.24)
      waterStreaks.push(room.children[room.children.length - 1])
    }
    for (const z of [-7.6, -2.7, 2.2, 7.1]) {
      piece(room, cube, bronze, side * 12.94, 0.61, z, 0.68, 1.44, 0.69)
      piece(room, cube, forge, side * 12.94, 1.39, z, 0.34, 0.14, 0.40)
    }
  }

  for (const z of [-10.06, 10.06]) {
    piece(room, cube, joints, 0, 0.2, z, 26.1, 0.44, 0.38)
    piece(room, cube, bronze, 0, 0.47, z, 26.1, 0.10, 0.48)
  }
  piece(room, cube, heat, 0, -0.84, -11.45, 16.8, 0.04, 2.25)
  for (let x = -7; x <= 7; x += 1.75) {
    piece(room, cube, joints, x, -0.75, -11.43, 0.18, 0.14, 2.34)
  }
  for (const x of [-7.65, 7.65]) {
    piece(room, cube, basalt, x, 1.92, -11.65, 2.05, 5.46, 1.5)
    piece(room, cube, bronze, x, 4.67, -11.65, 2.2, 0.28, 1.65)
  }
  piece(room, cube, joints, 0, 4.88, -11.65, 15.35, 0.92, 1.12)
  piece(room, cube, bronze, 0, 4.40, -11.28, 15.35, 0.18, 0.47)
  for (const x of [-5.55, 5.55]) {
    piece(room, cube, bronze, x, 2.17, -11.2, 0.13, 4.22, 0.13)
    piece(room, cube, forge, x, 0.13, -11.2, 0.57, 0.21, 0.57)
  }

  for (const { x, z, width, depth } of cruciblePiers) {
    piece(room, cube, joints, x, 0.15, z, width, 0.30, depth)
    piece(room, cube, basalt, x, 1.19, z, width, 2.05, depth)
    for (const y of [0.42, 1.06, 1.70]) {
      piece(room, cube, bronze, x, y, z, width, 0.09, depth)
    }
    piece(room, cube, walkway, x, 2.31, z, width, 0.24, depth)
    piece(room, cube, joints, x, 2.46, z, width * 0.79, 0.12, depth * 0.77)
    piece(room, cube, bronze, x, 2.535, z, 0.15, 0.04, depth * 0.60, Math.PI / 4)
    piece(room, cube, bronze, x, 2.535, z, 0.15, 0.04, depth * 0.60, -Math.PI / 4)
  }

  return {
    room,
    update(time: number) {
      waterStreaks.forEach((streak, index) => {
        streak.scale.z = 0.94 + Math.sin(time * 1.85 + index * 1.43) * 0.31
      })
      heat.emissiveIntensity = 0.75 + Math.sin(time * 2.5) * 0.11
    },
  }
}
