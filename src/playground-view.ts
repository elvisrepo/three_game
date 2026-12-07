import * as THREE from 'three'
import { bossRoomEntry, coverRoomEntry, dungeonWaterSweep, playgroundBounds, rangeMarks, rangeOrigin, waterBossEntry, waterGate, type PlaygroundMap } from './playground'

export function buildPlayground(playground: PlaygroundMap) {
  const waterDungeon = playground.kind === 'water-dungeon'
  const room = new THREE.Group()
  room.name = playground.region.name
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
    return mesh
  }
  function floor(front: number, back: number, color: number) {
    box(color, 0, -0.24, (front + back) / 2, 20, 0.48, front - back)
    for (let x = -8; x < 10; x += 2) box(0x455257, x, 0.005, (front + back) / 2, 0.023, 0.01, front - back)
    for (let z = back + 2; z < front; z += 2) box(0x455257, 0, 0.005, z, 20, 0.01, 0.023)
  }
  const { minZ, maxZ } = playgroundBounds
  if (waterDungeon) {
    floor(maxZ, waterBossEntry, 0x3e6168)
    floor(waterBossEntry, minZ, 0x345660)
    for (const x of [-9.2, 9.2]) box(0x729897, x, 0.009, (maxZ + minZ) / 2, 1.55, 0.018, maxZ - minZ - 0.5)
  } else {
    floor(maxZ, coverRoomEntry, 0x79806f)
    floor(coverRoomEntry, bossRoomEntry, 0x6c797c)
    floor(bossRoomEntry, minZ, 0x776b67)
  }
  for (const x of [-10, 10]) box(0x515e63, x, 0.49, (minZ + maxZ) / 2, 0.25, 1, maxZ - minZ)
  for (const z of [minZ, maxZ]) box(0x515e63, 0, 0.49, z, 20, 1, 0.25)
  for (const { x, z, width, depth, height } of playground.blockers) {
    box(0x4f5c63, x, height / 2, z, width, height, depth)
    box(0x849597, x, height + 0.025, z, width, 0.05, depth)
  }
  for (const z of waterDungeon ? [waterBossEntry] : [coverRoomEntry, bossRoomEntry]) {
    box(0xae9c65, 0, 0.013, z, 5.8, 0.025, 0.18)
  }
  const gate = waterDungeon
    ? box(0x203b45, waterGate.x, waterGate.height / 2, waterGate.z, waterGate.width, waterGate.height, waterGate.depth)
    : undefined
  if (gate) gate.name = 'Flooded hall gate'

  if (!waterDungeon) box(0x273e43, rangeOrigin.x, 0.015, rangeOrigin.z - 4, 0.12, 0.03, 8)
  for (const distance of waterDungeon ? [] : [0, ...rangeMarks]) {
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
    color: playground.kind === 'combat' && playground.element === 'fire' ? 0xff712d : 0x49caff, transparent: true, depthWrite: false,
  })
  const hazard = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), hazardMaterial)
  hazard.position.y = 0.035
  hazard.visible = false
  room.add(hazard)
  const water = waterDungeon ? buildWaterSweep(room) : undefined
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
    updateWater(sweep: ReturnType<typeof dungeonWaterSweep>, closed: boolean, time: number) {
      if (gate) gate.visible = closed
      water?.(sweep, time)
    },
  }
}

function buildWaterSweep(room: THREE.Group) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { front: { value: 0 }, band: { value: 0 }, windup: { value: 1 }, time: { value: 0 } },
    vertexShader: `
      varying vec2 uvOnFloor;
      void main() {
        uvOnFloor = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 uvOnFloor;
      uniform float front, band, windup, time;
      void main() {
        vec2 uv = uvOnFloor;
        float along = (uv.x - front) / band;
        float water = 1.0 - smoothstep(0.45, 0.5, abs(along));
        float foam = smoothstep(0.31, 0.45, along) * water;
        float ripple = 0.5 + 0.5 * sin(uv.y * 88.0 + along * 14.0 - time * 12.0);
        float border = 1.0 - smoothstep(0.004, 0.015, min(uv.y, 1.0 - uv.y));
        float arrow = abs(fract(uv.x * 8.0 + abs(fract(uv.y * 7.0) - 0.5) * 0.95) - 0.5);
        float guide = (1.0 - smoothstep(0.045, 0.09, arrow)) * 0.18 + border * 0.42;
        vec3 color = mix(vec3(0.08, 0.58, 0.82), vec3(0.79, 0.98, 1.0), foam + (1.0 - foam) * ripple * 0.34);
        float alpha = mix(water * (0.62 + foam * 0.32), guide + water * 0.43, windup);
        gl_FragColor = vec4(color, alpha);
      }
    `,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material)
  mesh.name = 'Dungeon water sweep'
  mesh.visible = false
  room.add(mesh)
  return (sweep: ReturnType<typeof dungeonWaterSweep>, time: number) => {
    mesh.visible = !!sweep && sweep.phase !== 'recovery'
    if (!sweep || !mesh.visible) return
    const width = 2 * sweep.halfTravel + sweep.width
    mesh.position.set(0, 0.044, sweep.z)
    mesh.scale.set(width, 1, sweep.depth)
    material.uniforms.front.value = 0.5 + sweep.x / width
    material.uniforms.band.value = sweep.width / width
    material.uniforms.windup.value = Number(sweep.phase === 'warning')
    material.uniforms.time.value = time
  }
}
