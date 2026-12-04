import * as THREE from 'three'
import { buildCourtyard } from './courtyard'
import { buildCrucibleApproach } from './crucible-approach-view'
import { buildCrucibleArena } from './crucible-arena-view'
import { cityObstacles, dungeonObstacles, fieldBounds, fieldCamps, fieldGuardian, fieldObstacles, type DungeonRoom } from './world'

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
  return mesh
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
  const fieldDepth = fieldBounds.maxZ - fieldBounds.minZ
  piece(room, cube, loam, 0, -0.49, (fieldBounds.minZ + fieldBounds.maxZ) / 2, 27.0, 0.86, fieldDepth + 0.8)
  const transforms = new Map<THREE.Material, THREE.Matrix4[]>()
  const trail = new Set([
    '0,9', '0,7', '-6,5', '-4,5', '-2,5', '0,5', '2,5', '4,5',
    '-6,3', '-6,1', '0,3', '0,1', '0,-1',
    '0,-3', '2,-3', '4,-3', '4,-5', '6,-5', '6,-7',
    '-2,-3', '-2,-5', '-2,-7', '-2,-9', '0,-9', '2,-9', '4,-9', '6,-9',
    '0,-11', '0,-13',
  ])
  const clearing = [0x727365, 0x6b6f60, 0x76776c].map(solid)
  for (let x = -12; x <= 12; x += 2) {
    for (let z = fieldBounds.minZ + 1; z < fieldBounds.maxZ; z += 2) {
      const inClearing = Math.hypot(x - fieldGuardian.position.x, z - fieldGuardian.position.z) <= 5.7
      const tile = trail.has(x + ',' + z) ? tracks[Math.abs(x * 13 + z * 7) % tracks.length]
        : inClearing ? clearing[Math.abs(x * 3 + z * 5) % clearing.length]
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
    for (let i = 0; i < 12; i++) {
      const x = edge * (13.02 + (i % 2) * 0.29)
      const z = fieldBounds.minZ + 0.7 + i * 2.65
      piece(room, cube, timber, x, 0.48, z, 0.31, 1.25, 0.31, i * 0.3)
      piece(room, cone, i % 2 ? hedge : moss, x, 1.46, z, 0.60 + i % 3 * 0.08, 2.02, 0.74, i)
    }
  }
  for (const { center: { x, z } } of fieldCamps) {
    for (let i = 0; i < 7; i++) {
      const angle = i / 7 * Math.PI * 2
      piece(room, boulder, pathStone, x + Math.cos(angle) * 0.53, 0.025,
        z + Math.sin(angle) * 0.53, 0.17, 0.065, 0.13, angle)
    }
    piece(room, cube, timber, x, 0.023, z, 0.67, 0.042, 0.24, 0.62)
    piece(room, boulder, torch, x, 0.25, z, 0.18, 0.35, 0.18)
  }
  for (const x of [-1.55, 1.55]) {
    piece(room, cube, timber, x, 0.58, 8.82, 0.22, 1.16, 0.22)
    piece(room, cube, torch, x, 1.19, 8.82, 0.17, 0.20, 0.17)
  }
  for (const x of [-2.35, 2.35]) {
    piece(room, cube, slate, x, 0.10, -11.9, 1.05, 0.20, 0.84)
    piece(room, cube, masonry, x, 0.64, -11.9, 0.64, 1.28, 0.57, x * 0.03)
    piece(room, cube, slate, x, 1.27, -11.9, 0.79, 0.18, 0.72)
    piece(room, boulder, torch, x, 1.44, -11.9, 0.13, 0.23, 0.13)
  }
  for (let index = 0; index < 16; index++) {
    const angle = index * Math.PI / 8
    piece(room, cube, pathStone, Math.cos(angle) * 4.25, 0.013, fieldGuardian.position.z + Math.sin(angle) * 4.25,
      0.54, 0.024, 0.19, -angle)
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
  const approach = buildCrucibleApproach()
  const arena = buildCrucibleArena()
  room.add(approach.room, arena.room)

  return {
    room,
    update(time: number) {
      approach.update(time)
      arena.update(time)
    },
  }
}
