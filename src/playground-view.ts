import * as THREE from 'three'
import { bossRoomEntry, coverRoomEntry, playgroundBounds, rangeMarks, rangeOrigin, type createPlayground } from './playground'

type Playground = ReturnType<typeof createPlayground>

export function playgroundCameraDepth(playerZ: number) {
  const { minZ, maxZ } = playgroundBounds
  const yardCenter = (maxZ + coverRoomEntry) / 2
  const coverCenter = (coverRoomEntry + bossRoomEntry) / 2
  const bossCenter = (bossRoomEntry + minZ) / 2
  const intoCover = 1 - THREE.MathUtils.smoothstep(playerZ, coverRoomEntry, coverRoomEntry + 5)
  const intoBoss = 1 - THREE.MathUtils.smoothstep(playerZ, bossRoomEntry, bossRoomEntry + 5)
  // Keep the near edge clear of the bottom combat bar.
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(yardCenter, coverCenter, intoCover), bossCenter, intoBoss) + 0.8
}

export function buildPlayground(playground: Playground) {
  const room = new THREE.Group()
  room.name = 'Combat Playground'
  const cube = new THREE.BoxGeometry(1, 1, 1)
  const materials = new Map<number, THREE.MeshStandardMaterial>()
  function box(color: number, x: number, y: number, z: number, width: number, height: number, depth: number) {
    let material = materials.get(color)
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: 0.92 })
      materials.set(color, material)
    }
    const mesh = new THREE.Mesh(cube, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(width, height, depth)
    mesh.castShadow = height > 0.5
    mesh.receiveShadow = true
    room.add(mesh)
  }
  function floor(front: number, back: number, color: number) {
    box(color, 0, -0.24, (front + back) / 2, 20, 0.48, front - back)
    for (let x = -8; x < 10; x += 2) box(0x455257, x, 0.005, (front + back) / 2, 0.023, 0.01, front - back)
    for (let z = back + 2; z < front; z += 2) box(0x455257, 0, 0.005, z, 20, 0.01, 0.023)
  }
  const { minZ, maxZ } = playgroundBounds
  floor(maxZ, coverRoomEntry, 0x79806f)
  floor(coverRoomEntry, bossRoomEntry, 0x6c797c)
  floor(bossRoomEntry, minZ, 0x776b67)
  for (const x of [-10, 10]) box(0x515e63, x, 0.49, (minZ + maxZ) / 2, 0.25, 1, maxZ - minZ)
  for (const z of [minZ, maxZ]) box(0x515e63, 0, 0.49, z, 20, 1, 0.25)
  for (const { x, z, width, depth, height } of playground.blockers) {
    box(0x4f5c63, x, height / 2, z, width, height, depth)
    box(0x849597, x, height + 0.025, z, width, 0.05, depth)
  }
  for (const z of [coverRoomEntry, bossRoomEntry]) box(0xae9c65, 0, 0.013, z, 5.8, 0.025, 0.18)

  box(0x273e43, rangeOrigin.x, 0.015, rangeOrigin.z - 4, 0.12, 0.03, 8)
  for (const distance of [0, ...rangeMarks]) {
    box(0xebe1a6, rangeOrigin.x, 0.02, rangeOrigin.z - distance, 1.7, 0.04, 0.1)
    const label = document.createElement('canvas')
    label.width = 96
    label.height = 64
    const context = label.getContext('2d')!
    context.fillStyle = '#223235'
    context.fillRect(0, 0, 96, 64)
    context.font = 'bold 40px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillStyle = '#fff3c2'
    context.fillText(String(distance), 48, 32)
    const texture = new THREE.CanvasTexture(label)
    texture.colorSpace = THREE.SRGBColorSpace
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.63), new THREE.MeshBasicMaterial({ map: texture }))
    mark.rotation.x = -Math.PI / 2
    mark.position.set(rangeOrigin.x - 1.45, 0.031, rangeOrigin.z - distance)
    room.add(mark)
  }

  const hazardMaterial = new THREE.MeshBasicMaterial({
    color: playground.element === 'fire' ? 0xff712d : 0x49caff, transparent: true, depthWrite: false,
  })
  const hazard = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), hazardMaterial)
  hazard.position.y = 0.035
  hazard.visible = false
  room.add(hazard)
  return {
    room,
    update() {},
    updateHazard(lane: { x: number; z: number; width: number; depth: number; warning: boolean } | undefined, time: number) {
      hazard.visible = !!lane
      if (!lane) return
      hazard.position.set(lane.x, 0.035, lane.z)
      hazard.scale.set(lane.width, 1, lane.depth)
      hazardMaterial.opacity = lane.warning ? 0.24 + Math.sin(time * 12) * 0.075 : 0.57
    },
  }
}
