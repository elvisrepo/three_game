import * as THREE from 'three'
import { arena, obstacles } from './navigation'

const stone = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.93 })
const floor = [0x586469, 0x606d70, 0x545f65, 0x626d70, 0x5a686b].map(stone)
const wall = [0x3f5158, 0x4b5a60, 0x47575b, 0x526367].map(stone)
const trim = stone(0x7a8885)
const mortar = stone(0x333e44)
const iron = stone(0x344044)
const patina = stone(0x546d63)
const timber = stone(0x40352f)
const brass = stone(0x8f7550)
const fabric = stone(0x2d656c)
const light = new THREE.MeshBasicMaterial({ color: 0xffc173 })
const water = new THREE.MeshStandardMaterial({ color: 0x244f56, roughness: 0.34, metalness: 0.18 })
const ripple = new THREE.MeshBasicMaterial({ color: 0x82bdaf, transparent: true, opacity: 0.19 })
const unitBox = new THREE.BoxGeometry(1, 1, 1)

export function buildCourtyard(blockers = obstacles) {
  const room = new THREE.Group()
  const tiles = new THREE.Group()
  const pieces = new Map<THREE.Material, Map<boolean, THREE.Matrix4[]>>()
  const tilePieces = new Map<THREE.Material, Map<boolean, THREE.Matrix4[]>>()
  let batches = pieces
  const pose = new THREE.Object3D()
  const waterLines = new THREE.Group()

  function block(surface: THREE.Material, width: number, height: number, depth: number,
    x: number, y: number, z: number, yaw = 0, shadow = height >= 0.19) {
    pose.position.set(x, y, z)
    pose.rotation.set(0, yaw, 0)
    pose.scale.set(width, height, depth)
    pose.updateMatrix()
    let byShadow = batches.get(surface)
    if (!byShadow) {
      byShadow = new Map()
      batches.set(surface, byShadow)
    }
    if (!byShadow.has(shadow)) byShadow.set(shadow, [])
    byShadow.get(shadow)!.push(pose.matrix.clone())
  }

  block(mortar, 26.7, 0.91, 20.65, 0, -0.48, 0)
  block(wall[0], 27.05, 0.17, 21, 0, -0.64, 0)
  block(iron, 30.35, 0.23, 24.1, 0, -1.19, -0.25)
  block(water, 29.55, 0.035, 23.32, 0, -1.04, -0.25, 0, false)
  const ripplePieces: THREE.Mesh[] = []
  for (const x of [-13.85, 13.85]) {
    for (let n = 0; n < 6; n++) {
      const line = new THREE.Mesh(unitBox, ripple)
      line.scale.set(0.33 + n % 3 * 0.13, 0.012, 0.03)
      line.position.set(x + (n % 3 - 1) * 0.27, -1.005, -9 + n * 3.45)
      waterLines.add(line)
      ripplePieces.push(line)
    }
    block(mortar, 0.38, 0.49, 23.8, x + Math.sign(x) * 0.94, -0.78, -0.25)
  }
  room.add(waterLines)

  batches = tilePieces
  for (let row = 0; row < 10; row++) {
    for (let column = 0; column < 13; column++) {
      const hash = (column * 17 + row * 11 + column * row) % 19
      const x = column * 2 - 12
      const z = row * 2 - 9
      const surface = floor[hash % floor.length]
      block(surface, 1.964, 0.075, 1.964, x, -0.0375, z)
      if ((column === 5 || column === 7) && row !== 8) {
        block(trim, 0.063, 0.016, 1.928, x + (column === 5 ? 0.87 : -0.87), 0.004, z)
      }
      if (hash === 6 || hash === 13) {
        block(wall[2], 0.34, 0.009, 0.026, x + 0.46, 0.003, z - 0.31, 0.47)
        block(wall[2], 0.16, 0.009, 0.025, x + 0.31, 0.003, z - 0.29, -0.41)
      }
    }
  }
  batches = pieces

  for (const direction of [-1, 1]) {
    const x = direction * arena.x
    block(mortar, 0.54, 0.80, 20.45, x, 0.39, 0)
    for (let i = 0; i < 10; i++) {
      const z = -9 + i * 2
      block(wall[i % wall.length], 0.59, 0.34, 1.966, x, 0.23, z)
      block(wall[(i + 2) % wall.length], 0.62, 0.29, 1.953, x, 0.58, z)
      block(trim, 0.69, 0.11, 1.965, x, 0.78, z)
      if (i % 2 === 0) {
        block(wall[1], 0.9, 1.17, 0.87, x, 0.58, z)
        block(trim, 0.98, 0.15, 0.95, x, 1.15, z)
      }
    }
    // Flush iron grates bridge the inside edge of the perimeter drains.
    for (const z of [-6, 0, 6]) {
      const gx = direction * 11.93
      block(mortar, 0.68, 0.014, 1.27, gx, 0.007, z)
      for (let i = -2; i <= 2; i++) block(iron, 0.64, 0.021, 0.067, gx, 0.014, z + i * 0.22)
      for (const side of [-1, 1]) block(trim, 0.045, 0.023, 1.28, gx + side * 0.34, 0.014, z)
    }
    for (const z of [-arena.z, arena.z]) {
      for (let i = 0; i < 6; i++) {
        const x = direction * (2.65 + i * 1.85)
        const far = z < 0
        block(wall[(i + 1) % wall.length], 1.81, far ? 0.94 : 0.38, 0.6, x, far ? 0.47 : 0.19, z)
        block(trim, 1.81, 0.12, 0.67, x, far ? 0.96 : 0.40, z)
        if (far) block(mortar, 1.78, 0.04, 0.62, x, 0.44, z)
      }
    }
  }

  // The high gate sits on the far wall, beyond the pathing area.
  const gateZ = -10.26
  for (const x of [-2.14, 2.14]) {
    block(wall[2], 1.00, 3.70, 1.02, x, 1.79, gateZ)
    for (let row = 0; row < 5; row++) {
      block(wall[row % wall.length], 1.04, 0.64, 0.14, x, 0.38 + row * 0.69, gateZ + 0.5)
    }
    block(trim, 1.18, 0.18, 1.15, x, 1.08, gateZ)
    block(trim, 1.21, 0.19, 1.19, x, 3.63, gateZ)
    block(brass, 0.24, 0.66, 0.19, x, 1.92, -9.63)
    block(light, 0.17, 0.25, 0.19, x, 1.98, -9.53)
    block(iron, 0.34, 0.12, 0.27, x, 2.15, -9.54)
  }
  block(mortar, 4.20, 0.54, 1.03, 0, 3.22, gateZ)
  block(trim, 5.43, 0.19, 1.29, 0, 3.80, gateZ)
  block(wall[1], 4.89, 0.41, 1.10, 0, 4.04, gateZ)
  block(trim, 5.12, 0.13, 1.19, 0, 4.28, gateZ)
  for (let i = -5; i <= 5; i++) {
    block(timber, 0.30, 2.92, 0.25, i * 0.311, 1.46, gateZ + 0.16)
    block(brass, 0.051, 2.89, 0.09, i * 0.311, 1.45, gateZ + 0.31)
  }
  for (const y of [0.47, 1.46, 2.53]) block(iron, 3.58, 0.15, 0.12, 0, y, gateZ + 0.32)
  for (const x of [-0.42, 0.42]) block(brass, 0.22, 0.22, 0.07, x, 1.45, gateZ + 0.40)
  for (const x of [-3.35, 3.35]) {
    block(wall[1], 0.76, 2.26, 0.73, x, 1.1, -10.33)
    block(brass, 0.95, 0.06, 0.09, x, 2.08, -9.9)
    block(fabric, 0.64, 1.03, 0.048, x, 1.52, -9.87)
    block(brass, 0.64, 0.08, 0.05, x, 1.04, -9.84)
  }
  for (const x of [-2, 2]) {
    block(wall[1], 0.84, 0.85, 0.91, x, 0.43, arena.z)
    block(trim, 0.92, 0.14, 0.98, x, 0.89, arena.z)
  }

  for (const [index, { x, z, width, depth }] of blockers.entries()) {
    block(mortar, width, 0.84, depth - 0.042, x, 0.42, z)
    for (let section = 0; section < 3; section++) {
      const faceX = x + (section - 1) * width / 3
      block(wall[(index + section) % wall.length], width / 3 - 0.027, 0.59, depth, faceX, 0.38, z)
    }
    block(trim, width, 0.13, depth, x, 0.91, z)
    if (index === 2) {
      block(iron, width * 0.83, 0.11, depth * 0.72, x, 0.99, z)
      for (let i = -3; i <= 3; i++) block(brass, 0.08, 0.043, depth * 0.61, x + width * i * 0.102, 1.062, z)
    } else {
      block(patina, width * 0.76, 0.034, depth * 0.69, x, 0.985, z)
      for (const end of [-1, 1]) block(wall[2], 0.15, 0.07, depth * 0.68, x + end * width * 0.30, 1.014, z)
      const post = x + (index === 0 ? -0.33 : 0.33) * width
      block(iron, 0.26, 0.34, 0.26, post, 1.15, z)
      block(light, 0.17, 0.19, 0.17, post, 1.37, z)
      block(brass, 0.28, 0.08, 0.28, post, 1.49, z)
    }
  }

  function addBatches(group: THREE.Group, source: typeof pieces) {
    for (const [surface, byShadow] of source) {
      for (const [shadow, matrices] of byShadow) {
        const batch = new THREE.InstancedMesh(unitBox, surface, matrices.length)
        matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix))
        batch.castShadow = shadow
        batch.receiveShadow = true
        group.add(batch)
      }
    }
  }
  addBatches(room, pieces)
  addBatches(tiles, tilePieces)
  room.add(tiles)

  return {
    room,
    tiles,
    update(time: number) {
      ripplePieces.forEach((line, index) => {
        line.scale.x = 0.30 + (index % 3) * 0.12 + 0.075 * Math.sin(time * 1.35 + index)
      })
    },
  }
}
