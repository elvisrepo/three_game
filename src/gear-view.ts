import * as THREE from 'three'
import { gearSlots, itemDefinition, type Equipment, type GearSlot, type ItemId } from './items'

const colors: Record<ItemId, [number, number]> = {
  'sluice-reaver': [0xa9bbc1, 0x588880],
  'runecarved-focus': [0x604e45, 0x74deca],
  'guardian-plate': [0x758385, 0x8dd6b9],
  'canalweave-mantle': [0x567f95, 0xa1d5e4],
  'floodgate-sigil': [0x55736d, 0x7ae0cf],
  'keeper-talisman': [0xb39260, 0xe2be77],
  'cinder-prism': [0x593f36, 0xff995c],
  'heat-sink': [0x616e7c, 0xb0e8fc],
  'stokesmith-plate': [0x695342, 0xf0ac57],
  'emberglass-focus': [0x56433e, 0xfd8261],
  'boiler-medallion': [0x674f42, 0xffb16b],
  'permafrost-seal': [0x7f9cae, 0xb3ecff],
  'blacksteel-harness': [0x424b59, 0xe58165],
  'sluice-longbow': [0x745440, 0x86d9bb],
  'emberwood-bow': [0x543b38, 0xf7a274],
  'ashwing-scale': [0x714940, 0xff985c],
  'cinderheart': [0x805142, 0xff9c73],
  'ashfang': [0x807071, 0xff9766],
  'talon-longbow': [0x724d42, 0xffab72],
}
const cube = new THREE.BoxGeometry(1, 1, 1)
const diamond = new THREE.OctahedronGeometry(1)
const shaft = new THREE.CylinderGeometry(0.55, 0.62, 1, 6)
const clasp = new THREE.TorusGeometry(0.075, 0.016, 5, 10)
const itemModels = new Map<ItemId, THREE.Group>()

function part(group: THREE.Group, shape: THREE.BufferGeometry, surface: THREE.Material,
  width: number, height: number, depth: number, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(shape, surface)
  mesh.position.set(x, y, z)
  mesh.scale.set(width, height, depth)
  mesh.castShadow = true
  group.add(mesh)
  return mesh
}

function outline(points: [number, number][]) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  return new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.015, bevelThickness: 0.013 })
}

function modelFor(id: ItemId) {
  const known = itemModels.get(id)
  if (known) return known
  const [base, highlight] = colors[id]
  const metal = new THREE.MeshStandardMaterial({ color: base, roughness: 0.63, metalness: 0.2 })
  const gem = new THREE.MeshStandardMaterial({ color: highlight, emissive: highlight, emissiveIntensity: 0.24, roughness: 0.68 })
  const group = new THREE.Group()
  const { slot } = itemDefinition(id)
  switch (slot) {
    case 'weapon': {
      if (itemDefinition(id).bow) {
        const limb = outline([[-0.23, -0.74], [0.01, -0.43], [0.09, -0.19], [0.10, 0.19], [0, 0.44],
          [-0.25, 0.74], [-0.32, 0.72], [-0.08, 0.39], [0.02, 0.16], [0.01, -0.16], [-0.10, -0.39], [-0.32, -0.72]])
        part(group, limb, metal, 1, 1, 0.8, 0, 0, -0.027)
        part(group, shaft, gem, 0.024, 1.43, 0.024, -0.27, 0, -0.014)
        part(group, cube, gem, 0.14, 0.19, 0.11, 0.036, 0, 0)
      } else if (id === 'sluice-reaver' || id === 'ashfang') {
        part(group, shaft, metal, 0.082, 0.26, 0.082, 0, 0.02, 0)
        part(group, cube, gem, 0.36, 0.07, 0.11, 0, 0.17, 0)
        const blade = outline([[-0.11, 0.17], [0.11, 0.17], [0.083, 0.78], [0, 0.98], [-0.083, 0.78]])
        part(group, blade, metal, 1, 1, 0.62, 0, 0, -0.021)
        part(group, diamond, gem, 0.032, 0.31, 0.019, 0, 0.51, 0.042)
      } else {
        part(group, shaft, metal, 0.095, 1.70, 0.095, 0, 0.32, 0)
        for (const y of [-0.49, 0.18, 0.98]) part(group, shaft, gem, 0.14, 0.095, 0.14, 0, y, 0)
        part(group, diamond, gem, 0.16, 0.24, 0.16, 0, 1.13, 0)
        for (const x of [-0.137, 0.137]) {
          part(group, diamond, metal, 0.055, 0.23, 0.075, x, 1.07, 0).rotation.z = -x * 2.7
        }
      }
      break
    }
    case 'armor': {
      const mantle = id === 'canalweave-mantle'
      const plate = outline(mantle
        ? [[-0.25, -0.34], [0.22, -0.44], [0.34, 0.14], [0.25, 0.30], [0.08, 0.24], [-0.16, 0.32], [-0.35, 0.13]]
        : [[-0.22, -0.30], [0.22, -0.30], [0.33, 0.11], [0.26, 0.27], [0.12, 0.29],
          [0, 0.20], [-0.12, 0.29], [-0.26, 0.27], [-0.33, 0.11]])
      part(group, plate, metal, 1, 1, 1.35, 0, 0, 0)
      part(group, plate, metal, 0.9, mantle ? 1.15 : 0.93, 1, 0, -0.02, -0.45).rotation.y = Math.PI
      for (const side of [-1, 1]) {
        part(group, diamond, metal, 0.18, 0.13, 0.20, side * 0.33, 0.24, -0.12)
        const trim = part(group, cube, gem, 0.034, 0.36, 0.045, side * 0.224, -0.075, 0.12)
        trim.rotation.z = -side * 0.22
      }
      if (id === 'stokesmith-plate' || id === 'blacksteel-harness') {
        for (const y of [-0.10, 0.015, 0.13]) part(group, cube, gem, 0.31, 0.027, 0.034, 0, y, 0.108)
      } else part(group, diamond, gem, 0.125, 0.15, 0.063, 0, 0.07, 0.128)
      break
    }
    case 'trinket': {
      part(group, clasp, metal, 1, 1, 1, 0, 0, 0)
      const crystal = id === 'heat-sink' || id === 'permafrost-seal' ? 0.15 : 0.09
      part(group, diamond, gem, 0.069, crystal, 0.039, 0, -0.096, 0.018)
      break
    }
  }
  itemModels.set(id, group)
  return group
}

export function createGearPreview(id: ItemId) {
  return modelFor(id).clone(true)
}

export function attachGear(root: THREE.Object3D) {
  const anchors: Partial<Record<GearSlot, THREE.Group>> = {}
  const applied: Equipment = {}
  const originalSocket = root.getObjectByName('WeaponSocket')
  const originalWeapon = originalSocket ? [...originalSocket.children] : []
  const mixedHand = root.getObjectByName('mixamorigRightHand_0')
  const isMixamo = !!mixedHand
  const chest = root.getObjectByName(isMixamo ? 'mixamorigSpine2_0' : 'Chest')
  const hips = root.getObjectByName(isMixamo ? 'mixamorigHips_0' : 'Hips')
  root.updateMatrixWorld(true)

  function anchor(slot: GearSlot, joint: THREE.Object3D | undefined, position: THREE.Vector3, rotation = new THREE.Quaternion()) {
    if (!joint) return
    const node = new THREE.Group()
    node.name = 'Equipped ' + slot
    const desired = new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(1, 1, 1))
    desired.premultiply(joint.matrixWorld.clone().invert()).decompose(node.position, node.quaternion, node.scale)
    joint.add(node)
    anchors[slot] = node
  }

  if (originalSocket) {
    anchor('weapon', originalSocket, originalSocket.getWorldPosition(new THREE.Vector3()),
      originalSocket.getWorldQuaternion(new THREE.Quaternion()))
  } else if (mixedHand) {
    const index = mixedHand.getObjectByName('mixamorigRightHandIndex1_0')
    const pinky = mixedHand.getObjectByName('mixamorigRightHandPinky1_0')
    const contact = mixedHand.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, -0.11, 0.02))
    const axis = index && pinky ? index.getWorldPosition(new THREE.Vector3()).sub(pinky.getWorldPosition(new THREE.Vector3())).normalize()
      : new THREE.Vector3(0, 1, 0)
    anchor('weapon', mixedHand, contact, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis))
  }
  if (chest) anchor('armor', chest, new THREE.Vector3(0, isMixamo ? 1.50 : 1.49, isMixamo ? 0.24 : 0.30))
  if (hips) anchor('trinket', hips, new THREE.Vector3(-0.25, isMixamo ? 1.13 : 1.14, isMixamo ? 0.21 : 0.26))

  return (equipment: Equipment) => {
    for (const slot of gearSlots) {
      const item = equipment[slot]
      const node = anchors[slot]
      if (!node || applied[slot] === item) continue
      applied[slot] = item
      node.clear()
      if (item) node.add(modelFor(item).clone(true))
      if (slot === 'weapon') originalWeapon.forEach(mesh => { mesh.visible = !item })
    }
  }
}
