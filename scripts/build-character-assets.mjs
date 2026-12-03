import { mkdir, writeFile } from 'node:fs/promises'
import * as THREE from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { buildDragon } from './dragon-model.mjs'
import { sculptCinderDemon, sculptVeyr } from './veyr-model.mjs'

// GLTFExporter uses FileReader to assemble the binary buffer in a browser.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend?.()
  }
}

const palette = {
  leather: 0x392a23, sole: 0x262524, linen: 0xd7c6a4, skin: 0xc59065, hair: 0x4b3329,
  green: 0x527d63, mint: 0xa7cb96, gold: 0xd7a153, steel: 0xa7b9bd,
  iron: 0x525e68, silver: 0x81919a, shadow: 0x272d35, rust: 0xa53f34, orange: 0xd98959,
  violet: 0x68488a, plum: 0x322443, lilac: 0xb789c9, rune: 0xf9a6ff,
  blue: 0x3d688d, navy: 0x223a57, ice: 0xa9cfdf,
  hunter: 0x6e7850, bark: 0x785438, feather: 0xe3b272,
  granite: 0x626967, basalt: 0x343c41, jade: 0x75c3af,
  ember: 0xffac64, slag: 0x69504b, clinker: 0x3e302d,
}
const surfaces = Object.fromEntries(Object.entries(palette).map(([name, color]) => [
  name, new THREE.MeshStandardMaterial({ name, color, flatShading: true, roughness: 0.76 }),
]))
surfaces.rune.emissive.setHex(0xca55d5)
surfaces.rune.emissiveIntensity = 0.75
surfaces.jade.emissive.setHex(0x25604f)
surfaces.jade.emissiveIntensity = 0.9
surfaces.ember.emissive.setHex(0xd65c26)
surfaces.ember.emissiveIntensity = 0.95

function mesh(parent, geometry, surface, position) {
  const part = new THREE.Mesh(geometry, surfaces[surface])
  part.position.set(...position)
  parent.add(part)
  return part
}

function crystal(parent, surface, position, size, detail = 0) {
  const part = mesh(parent, new THREE.IcosahedronGeometry(1, detail), surface, position)
  part.scale.set(...size)
  return part
}

function tapered(parent, surface, position, height, top, base, depth = 1) {
  const part = mesh(parent, new THREE.CylinderGeometry(top, base, height, 6), surface, position)
  part.scale.z = depth
  return part
}

function plate(parent, surface, position, outline, depth, bevel = 0.024) {
  const shape = new THREE.Shape()
  outline.forEach(([x, y], index) => index ? shape.lineTo(x, y) : shape.moveTo(x, y))
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  })
  geometry.translate(0, 0, -depth / 2)
  return mesh(parent, geometry, surface, position)
}

function block(parent, surface, position, width, height, depth, corner = 0.035) {
  const x = width / 2
  const y = height / 2
  return plate(parent, surface, position, [
    [-x + corner, -y], [x - corner, -y], [x, -y + corner], [x, y - corner],
    [x - corner, y], [-x + corner, y], [-x, y - corner], [-x, -y + corner],
  ], depth)
}

function buildCharacter(kind) {
  const warden = kind === 'furnace-warden'
  const guardian = kind === 'stone-guardian' || warden
  const glow = warden ? 'ember' : 'jade'
  const outer = warden ? 'slag' : 'granite'
  const inner = warden ? 'clinker' : 'basalt'
  const guard = kind === 'gate-guard' || guardian
  const mage = kind === 'mage'
  const veyr = kind === 'veyr'
  const demon = kind === 'cinder-demon'
  const archer = kind === 'archer'
  const caster = kind === 'rune-caster' || mage || veyr
  const root = new THREE.Group()
  root.name = veyr ? 'Veyr' : demon ? 'CinderDemon' : warden ? 'FurnaceWarden' : guardian ? 'StoneGuardian'
    : guard ? 'GateGuard' : mage ? 'Mage' : caster ? 'RuneCaster' : archer ? 'Archer' : 'Novice'
  const joints = {}

  function joint(name, parent, position) {
    const bone = new THREE.Bone()
    bone.name = name
    bone.position.set(...position)
    parent.add(bone)
    joints[name] = bone
    return bone
  }

  const stance = joint('Stance', root, [0, 0, 0])
  const hips = joint('Hips', stance, [0, 0.99, 0])
  const chest = joint('Chest', hips, [0, 0.16, 0])
  const head = joint('Head', chest, [0, 0.64, 0])
  const cloth = guardian ? inner : guard ? 'rust' : mage ? 'blue' : caster ? 'violet' : archer ? 'hunter' : 'green'
  const lining = mage ? 'navy' : 'plum'
  const accent = mage ? 'ice' : 'lilac'
  tapered(hips, 'leather', [0, 0.09, 0], 0.27, 0.36, 0.38, 0.71)
  tapered(chest, guard ? 'shadow' : cloth, [0, 0.23, 0], 0.53, guard ? 0.54 : 0.44, 0.31, 0.62)
  tapered(chest, 'leather', [0, -0.04, 0], 0.11, 0.37, 0.37, 0.78)
  block(chest, 'gold', [0, -0.04, 0.283], 0.16, 0.13, 0.065)
  if (guard) {
    plate(chest, guardian ? outer : 'iron', [0, 0.25, 0.245], [
      [-0.28, -0.23], [0.28, -0.23], [0.41, 0.05], [0.43, 0.23], [0.29, 0.28], [-0.29, 0.28], [-0.43, 0.23], [-0.41, 0.05],
    ], 0.15)
    plate(chest, cloth, [0, 0.23, 0.355], [[-0.11, 0.28], [0.11, 0.28], [0.11, -0.35], [0, -0.46], [-0.11, -0.35]], 0.018)
    block(chest, guardian ? glow : 'silver', [0, 0.28, guardian ? 0.409 : 0.387], guardian ? 0.29 : 0.12, guardian ? 0.29 : 0.12, 0.018).rotation.z = Math.PI / 4
    crystal(head, guardian ? outer : 'iron', [0, 0.20, 0], [0.39, 0.43, 0.35], 1)
    block(head, 'shadow', [0, 0.19, 0.30], 0.43, 0.12, 0.048)
    block(head, guardian ? glow : 'orange', [0, 0.19, 0.334], 0.32, 0.036, 0.025, 0.011)
    if (!guardian) plate(head, 'rust', [0, 0.48, -0.03], [[-0.19, -0.06], [-0.16, 0.12], [0.07, 0.15], [0.21, 0.02], [0.17, -0.11]], 0.16).rotation.y = Math.PI / 2
  } else if (caster) {
    tapered(hips, lining, [0, -0.16, 0], 0.47, 0.29, 0.43, 0.70)
    plate(hips, accent, [0, 0.02, 0.22], [[-0.10, 0], [0.10, 0], [0.09, -0.49], [0, -0.59], [-0.09, -0.49]], 0.035)
    crystal(head, cloth, [0, 0.25, -0.04], [0.38, 0.51, 0.34], 1)
    plate(head, lining, [0, 0.19, 0.25], [[-0.23, 0.15], [0, 0.29], [0.23, 0.15], [0.15, -0.15], [-0.15, -0.15]], 0.07)
    for (const x of [-0.094, 0.094]) block(head, mage ? accent : 'rune', [x, 0.20, 0.31], 0.07, 0.05, 0.018, 0.014)
    tapered(chest, accent, [0, 0.46, 0], 0.16, 0.32, 0.39, 0.84)
  } else {
    const strap = block(chest, 'linen', [0.035, 0.25, 0.26], 0.11, 0.56, 0.035)
    strap.rotation.z = -0.57
    tapered(chest, 'mint', [0, 0.49, 0], 0.13, 0.30, 0.34, 0.92)
    crystal(head, 'skin', [0, 0.20, 0.055], [0.28, 0.34, 0.27], 1)
    crystal(head, 'hair', [0, 0.315, -0.038], [0.29, 0.25, 0.28], 1)
    block(head, 'linen', [0, 0.285, 0.26], 0.39, 0.055, 0.024, 0.018)
  }

  if (archer) {
    tapered(head, 'hunter', [0, 0.295, -0.04], 0.29, 0.18, 0.36, 0.9)
    block(head, 'bark', [0, 0.247, 0.19], 0.66, 0.105, 0.53)
    crystal(head, 'feather', [-0.18, 0.51, -0.18], [0.09, 0.27, 0.034]).rotation.z = 0.5
    const quiver = new THREE.Group()
    quiver.name = 'Quiver'
    quiver.position.set(0.19, 0.29, -0.36)
    quiver.rotation.z = -0.28
    chest.add(quiver)
    tapered(quiver, 'bark', [0, 0, 0], 0.70, 0.15, 0.116)
    tapered(quiver, 'gold', [0, 0.31, 0], 0.07, 0.157, 0.157)
    for (const x of [-0.064, 0, 0.064]) {
      tapered(quiver, 'linen', [x, 0.43 + Math.abs(x), 0], 0.23, 0.013, 0.013)
      crystal(quiver, 'feather', [x, 0.55 + Math.abs(x), 0], [0.036, 0.09, 0.029])
    }
  }

  const cape = joint('Cape', chest, [0, 0.43, -0.29])
  if (demon) {
    joint('WingR', chest, [0.29, 0.47, -0.24])
    joint('WingL', chest, [-0.29, 0.47, -0.24])
    const tail = joint('Tail', hips, [0, -0.02, -0.21])
    joint('TailTip', tail, [0.08, -0.46, -0.72])
  }
  plate(cape, cloth, [0, 0, 0], [
    [-0.36, 0], [0.36, 0], [0.42, -0.66], [0.25, caster ? -1.11 : -0.83], [-0.30, caster ? -1.11 : -0.85], [-0.44, -0.71],
  ], 0.055).rotation.x = 0.16
  plate(cape, guard ? 'orange' : caster ? accent : 'mint', [0, -0.12, -0.045], [[-0.07, 0], [0.07, 0], [0.07, -0.49], [0, -0.59], [-0.07, -0.49]], 0.012).rotation.x = 0.16

  for (const [side, sign] of [['R', 1], ['L', -1]]) {
    const shoulder = joint('Arm' + side, chest, [(guard ? 0.53 : 0.41) * sign, 0.40, 0])
    const elbow = joint('Elbow' + side, shoulder, [0, -0.32, 0])
    const hand = joint('Hand' + side, elbow, [0, -0.31, 0])
    tapered(shoulder, cloth, [0, -0.15, 0], 0.31, guard ? 0.18 : 0.145, 0.12)
    crystal(shoulder, guardian ? outer : guard ? 'silver' : caster ? accent : side === 'L' ? 'steel' : 'green', [sign * 0.055, -0.065, 0],
      guardian ? [0.42, 0.31, 0.36] : guard ? [0.33, 0.24, 0.31] : [0.22, 0.18, 0.21], 1)
    if (guardian) crystal(shoulder, glow, [sign * 0.21, 0.03, 0.29], [0.094, 0.12, 0.07])
    tapered(elbow, guard ? 'iron' : 'leather', [0, -0.16, 0], 0.29, 0.14, 0.12)
    crystal(hand, guard ? 'shadow' : 'skin', [0, -0.05, 0], [0.13, 0.14, 0.12], 1)

    const leg = joint('Leg' + side, hips, [sign * 0.205, 0, 0])
    const knee = joint('Knee' + side, leg, [0, -0.43, 0])
    const boot = joint('Boot' + side, knee, [0, -0.41, 0])
    tapered(leg, 'shadow', [0, -0.21, 0], 0.43, 0.19, 0.155, 0.87)
    tapered(knee, guard ? 'iron' : 'leather', [0, -0.18, 0], 0.37, 0.16, 0.12, 0.87)
    if (guard) crystal(knee, 'silver', [0, -0.02, 0.128], [0.17, 0.17, 0.09])
    block(boot, 'sole', [0, -0.055, 0.11], 0.24, 0.17, 0.41)
  }

  const socket = joint('WeaponSocket', archer ? joints.HandL : joints.HandR, [0, -0.06, 0.055])
  socket.rotation.z = -0.26
  if (guard) {
    tapered(socket, 'leather', [0, 0.30, 0], 1.07, 0.066, 0.065)
    block(socket, guardian ? outer : 'iron', [0, 0.78, 0], 0.36, 0.38, 0.78, 0.07)
    for (const z of [-0.39, 0.39]) block(socket, guardian ? inner : 'silver', [0, 0.78, z], 0.35, 0.34, 0.075)
    block(socket, guardian ? glow : 'orange', [0, 0.78, 0.04], 0.386, 0.12, 0.15)
  } else if (caster && !veyr) {
    tapered(socket, lining, [0, 0.22, 0], 1.68, 0.075, 0.046)
    tapered(socket, 'gold', [0, 0.92, 0], 0.18, 0.12, 0.07)
    tapered(socket, 'gold', [0, -0.53, 0], 0.14, 0.067, 0.067)
    for (const x of [-0.16, 0.16]) {
      const prong = crystal(socket, 'gold', [x, 1.09, 0], [0.085, 0.24, 0.10])
      prong.rotation.z = x * -1.6
    }
    const gem = crystal(socket, mage ? accent : 'rune', [0, 1.24, 0], [0.18, 0.28, 0.16])
    gem.name = 'RuneGem'
  } else if (archer) {
    plate(socket, 'bark', [0, 0, 0], [
      [-0.23, -0.70], [-0.02, -0.41], [0.07, -0.17], [0.09, 0.17], [0.00, 0.41], [-0.23, 0.70],
      [-0.29, 0.69], [-0.10, 0.38], [-0.01, 0.15], [-0.03, -0.15], [-0.11, -0.38], [-0.29, -0.69],
    ], 0.062, 0.012)
    tapered(socket, 'linen', [-0.247, 0, -0.02], 1.39, 0.011, 0.011)
    block(socket, 'gold', [0.026, 0, 0], 0.10, 0.19, 0.094)
  } else if (!veyr) {
    tapered(socket, 'leather', [0, 0.03, 0], 0.27, 0.051, 0.051)
    block(socket, 'gold', [0, 0.18, 0], 0.37, 0.07, 0.09)
    plate(socket, 'steel', [0, 0.19, 0], [[-0.11, 0], [0.11, 0], [0.085, 0.66], [0, 0.86], [-0.085, 0.66]], 0.06, 0.012)
    plate(socket, 'linen', [0, 0.21, 0.045], [[-0.025, 0], [0.025, 0], [0, 0.75]], 0.01, 0)
  }

  const neutral = {
    ArmR: [-0.2, 0, 0.28], ArmL: [-0.08, 0, -0.28], ElbowR: [-0.7, 0, 0], ElbowL: [-0.3, 0, 0],
    Cape: [0.20, 0, 0],
  }
  if (demon) Object.assign(neutral, {
    ArmR: [-0.32, 0.17, 0.27], ArmL: [-0.32, -0.17, -0.27], ElbowR: [-0.73, 0, 0], ElbowL: [-0.73, 0, 0],
    WingR: [0.19, 0.67, -0.18], WingL: [0.19, -0.67, 0.18], Tail: [-0.1, 0.42, 0.03], TailTip: [0.22, 0.45, 0.12],
  })
  if (caster) {
    neutral.ArmR = [-0.55, 0, 0.48]
    neutral.ElbowR = [-0.22, 0, 0.18]
    neutral.WeaponSocket = [0.72, 0, -0.26]
    socket.rotation.set(...neutral.WeaponSocket, 'YXZ')
  }
  if (archer) {
    neutral.ArmL = [-0.32, 0, -0.35]
    neutral.ElbowL = [-0.24, 0, 0]
    neutral.WeaponSocket = [0.56, -0.06, 0.20]
    socket.rotation.set(...neutral.WeaponSocket, 'YXZ')
  }
  const ready = { Chest: [-0.15, -0.52, 0.16], ArmR: [-2.67, 0.15, 0.56], ElbowR: [-0.42, 0, 0], ArmL: [-0.72, 0, -0.58], Cape: [0.39, -0.1, 0.1] }
  const impact = { Chest: [0.43, 0.28, -0.19], ArmR: [-1.17, 0, 0.07], ElbowR: [-0.14, 0, 0], ArmL: [0.42, 0, -0.47], LegL: [-0.24, 0, 0], Cape: [0.72, 0.17, -0.18] }
  const swordBack = { Chest: [-0.06, -0.55, 0.19], ArmR: [-1.64, 0, 1.25], ElbowR: [-0.76, 0, 0], ArmL: [-0.65, 0, -0.51], Cape: [0.38, -0.28, 0.1] }
  const swordThrough = { Chest: [0.17, 0.53, -0.20], ArmR: [-1.41, -0.74, -0.39], ElbowR: [-0.31, 0, 0], ArmL: [0.25, 0, -0.56], Cape: [0.45, 0.28, -0.1] }

  function clip(name, duration, frames) {
    const keys = Object.keys(joints).filter(key => caster || archer || key !== 'WeaponSocket')
    const times = frames.map(([phase]) => phase * duration)
    const tracks = keys.map(key => {
      const values = frames.flatMap(([, pose]) => {
        const rotation = pose[key] ?? neutral[key] ?? [0, 0, 0]
        return new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation, 'YXZ')).toArray()
      })
      return new THREE.QuaternionKeyframeTrack(key + '.quaternion', times, values)
    })
    return new THREE.AnimationClip(name, duration, tracks)
  }

  const stride = (swing, rightKnee, leftKnee) => ({
    Chest: [guard ? 0.13 : 0.19, swing * 0.14, 0],
    ArmR: [-0.23 - swing * 0.62, 0, 0.26], ArmL: [-0.19 + swing * 0.62, 0, -0.27],
    LegR: [swing, 0, -0.08], LegL: [-swing, 0, 0.08],
    KneeR: [rightKnee, 0, 0], KneeL: [leftKnee, 0, 0],
    Cape: [0.54 + swing * 0.15, swing * 0.12, 0],
    ...(demon ? {
      WingR: [0.14 + swing * 0.16, 0.76, -0.16], WingL: [0.14 - swing * 0.16, -0.76, 0.16],
      Tail: [0.02, 0.39 + swing * 0.27, 0.04], TailTip: [0.15, 0.40 - swing * 0.21, 0.15],
    } : {}),
  })
  const idleRise = { Chest: [-0.055, 0.045, 0.025], Head: [-0.034, 0, 0], Cape: [0.26, 0.06, 0] }
  if (demon) Object.assign(idleRise, {
    WingR: [0.05, 0.57, -0.07], WingL: [0.05, -0.57, 0.07], Tail: [-0.04, 0.31, 0.04], TailTip: [0.28, 0.54, 0.18],
  })
  const clips = [
    clip('Idle', 2.3, [[0, neutral], [0.5, idleRise], [1, neutral]]),
    clip('Run', guard ? 0.69 : 0.48, [[0, stride(0.66, 0.22, 0.62)], [0.25, stride(0, 0.85, 0.13)],
      [0.5, stride(-0.66, 0.62, 0.22)], [0.75, stride(0, 0.13, 0.85)], [1, stride(0.66, 0.22, 0.62)]]),
    clip('Hit', 0.17, [[0, { Chest: [-0.31, -0.12, 0.21], Head: [-0.20, 0, -0.12], ArmL: [-0.46, 0, -0.58] }], [1, neutral]]),
    clip('Die', 0.58, [[0, neutral], [0.35, { Stance: [-0.22, 0, -0.36], Chest: [0.35, 0, 0], LegL: [-0.4, 0, 0] }],
      [1, { Stance: [-1.51, 0, -0.29], ArmR: [-0.55, 0, 0.85], ArmL: [0.36, 0, -0.54], LegL: [-0.23, 0, 0] }]]),
  ]
  const fall = clips.find(clip => clip.name === 'Die')
  fall.tracks.push(new THREE.VectorKeyframeTrack('Stance.position', [0, 0.23, 0.58], [0, 0, 0, 0, 0, 0, 0, 0.32, 0]))
  if (guardian) {
    const sweepReady = { Chest: [-0.1, -0.84, 0.15], ArmR: [-1.45, -0.1, 1.10], ElbowR: [-0.72, 0, 0], ArmL: [-0.86, 0, -0.50] }
    const sweepHit = { Chest: [0.28, 0.99, -0.13], ArmR: [-1.30, -0.64, -0.50], ElbowR: [-0.12, 0, 0], ArmL: [0.40, 0, -0.45] }
    if (warden) {
      for (const x of [-0.28, 0.28]) {
        crystal(chest, 'clinker', [x, 0.32, -0.33], [0.19, 0.34, 0.21])
        crystal(chest, 'ember', [x, 0.52, -0.33], [0.088, 0.15, 0.083])
      }
      clips.push(
        clip('HeatWindup', 1.42, [[0, neutral], [0.4, ready], [0.83, ready], [1, impact]]),
        clip('HeatRelease', 0.32, [[0, impact], [0.32, impact], [1, neutral]]),
      )
    }
    clips.push(
      clip('SweepWindup', 1.22, [[0, neutral], [0.44, sweepReady], [0.83, sweepReady], [1, sweepHit]]),
      clip('SweepRelease', 0.32, [[0, sweepHit], [0.22, sweepHit], [1, neutral]]),
      clip('SigilWindup', 1.48, [[0, neutral], [0.42, ready], [0.82, ready], [1, impact]]),
      clip('SigilRelease', 0.32, [[0, impact], [0.32, impact], [1, neutral]]),
    )
  } else if (demon) {
    const clawReady = { Chest: [-0.25, -0.39, 0.13], Head: [0.1, 0.14, -0.03],
      ArmR: [-1.47, -0.16, 0.79], ElbowR: [-0.65, 0, 0], ArmL: [-0.78, -0.2, -0.42],
      WingR: [-0.16, 0.28, 0.11], WingL: [-0.16, -0.28, -0.11], Tail: [0.21, 0.73, -0.02] }
    const clawHit = { Chest: [0.36, 0.57, -0.18], Head: [-0.12, -0.18, 0.04],
      ArmR: [-1.25, -0.38, -0.67], ElbowR: [-0.24, 0, 0], ArmL: [0.28, 0, -0.56],
      WingR: [0.58, 0.72, -0.32], WingL: [0.58, -0.72, 0.32], Tail: [0.12, 0.2, -0.19] }
    clips.push(
      clip('Windup', 0.93, [[0, neutral], [0.41, clawReady], [0.80, clawReady], [1, clawHit]]),
      clip('Slam', 0.32, [[0, clawHit], [0.26, clawHit], [1, neutral]]),
    )
  } else if (guard) {
    clips.push(
      clip('Windup', 1.05, [[0, neutral], [0.43, ready], [0.87, ready], [1, impact]]),
      clip('Slam', 0.32, [[0, impact], [0.34, impact], [1, neutral]]),
    )
  } else if (caster) {
    const gather = {
      Chest: [-0.16, -0.28, 0.08], Head: [-0.20, 0, 0], ArmR: [-2.56, 0, 0.45],
      ElbowR: [-0.42, 0, 0], ArmL: [-1.35, 0, -0.48], Cape: [0.61, -0.10, 0],
      WeaponSocket: [3.05, -0.1, -0.16],
    }
    const release = {
      Chest: [0.29, 0.18, -0.12], ArmR: [-1.08, 0.38, 0.18], ElbowR: [-0.16, 0, 0],
      ArmL: [-1.35, -0.30, 0.02], Cape: [0.83, 0.18, 0.1], WeaponSocket: [2.04, -0.22, -0.20],
    }
    if (veyr) {
      const marked = { ...gather, ArmL: [-2.53, -0.24, -0.63], Head: [-0.41, 0, 0], Cape: [0.73, 0, 0.1] }
      const seal = { ...release, Chest: [0.45, 0, 0], ArmR: [-0.63, 0, 0.35], ArmL: [-0.65, 0, -0.35] }
      clips.push(
        clip('Windup', 1.38, [[0, neutral], [0.38, gather], [0.81, gather], [1, release]]),
        clip('Release', 0.32, [[0, release], [0.36, release], [1, neutral]]),
        clip('SigilWindup', 1.24, [[0, neutral], [0.35, marked], [0.83, marked], [1, seal]]),
        clip('SigilRelease', 0.32, [[0, seal], [0.35, seal], [1, neutral]]),
        clip('Recover', 1.35, [[0, seal], [0.22, { Chest: [0.46, 0, 0], Head: [0.39, 0, 0], ArmR: [0.26, 0, 0.39], ArmL: [0.27, 0, -0.43] }],
          [0.81, { Chest: [0.33, 0, 0], Head: [0.28, 0, 0] }], [1, neutral]]),
      )
    } else if (mage) {
      clips.push(
        clip('Attack', 0.44, [[0, neutral], [0.26, gather], [0.455, release], [1, neutral]]),
        clip('Cleave', 0.55, [[0, neutral], [0.32, gather], [0.455, release], [1, neutral]]),
        clip('Cast', 0.49, [[0, neutral], [0.32, gather], [0.572, release], [1, neutral]]),
        clip('QuickCast', 0.36, [[0, release], [0.35, release], [1, neutral]]),
        clip('ThrowCast', 0.36, [[0, gather], [0.18, { ...release, ArmL: [-1.95, -0.24, -0.58] }], [0.45, release], [1, neutral]]),
        clip('GroundCast', 0.36, [[0, { ...gather, Chest: [0.22, -0.28, 0.08] }],
          [0.23, { ...release, ArmR: [-0.74, 0.38, 0.18], Chest: [0.44, 0.12, -0.07] }], [1, neutral]]),
        clip('Channel', 1.2, [[0, release], [0.23, { ...release, Chest: [0.18, 0.29, -0.17] }],
          [0.57, release], [0.88, { ...release, Cape: [0.96, 0.19, 0.05] }], [1, neutral]]),
      )
    } else {
      clips.push(
        clip('Windup', 1.22, [[0, neutral], [0.45, gather], [0.84, gather], [1, release]]),
        clip('Release', 0.32, [[0, release], [0.32, release], [1, neutral]]),
      )
    }
  } else if (archer) {
    const draw = {
      Chest: [0.04, -0.34, -0.05], Head: [-0.08, 0.24, 0.02],
      ArmL: [-1.44, -0.12, -0.28], ElbowL: [-0.13, 0, 0], WeaponSocket: [1.53, -0.08, 0.15],
      ArmR: [-1.05, 0.54, 0.82], ElbowR: [-1.64, 0, -0.46], Cape: [0.38, -0.17, 0.10],
    }
    const release = {
      ...draw, Chest: [0.10, -0.18, -0.06], ArmR: [-0.42, 0.42, 1.20], ElbowR: [-1.12, 0, -0.22],
    }
    const shot = (name, duration, impact) =>
      clip(name, duration, [[0, neutral], [impact - 0.09, draw], [impact, release], [0.75, release], [1, neutral]])
    clips.push(shot('Attack', 0.44, 0.20 / 0.44), shot('Cleave', 0.55, 0.25 / 0.55), shot('Cast', 0.49, 0.28 / 0.49))
  } else {
    clips.push(
      clip('Attack', 0.44, [[0, neutral], [0.29, swordBack], [0.455, swordThrough], [0.72, swordThrough], [1, neutral]]),
      clip('Cleave', 0.55, [[0, neutral], [0.26, { ...swordBack, Chest: [-0.2, -0.94, 0.23] }], [0.455, swordThrough], [0.72, swordThrough], [1, neutral]]),
      clip('Cast', 0.49, [[0, neutral], [0.35, { ArmL: [-2.15, -0.18, -0.48], ElbowL: [-0.32, 0, 0] }],
        [0.57, { Chest: [0.34, -0.28, 0.08], ArmL: [-1.49, 0, -0.17], ElbowL: [-0.1, 0, 0] }], [1, neutral]]),
    )
  }
  if (veyr) sculptVeyr(root, joints)
  if (demon) sculptCinderDemon(root, joints)
  return { root, clips }
}

const target = new URL('../public/models/', import.meta.url)
await mkdir(target, { recursive: true })
const requested = new Set(process.argv.slice(2))
for (const [name, scale] of [['novice', 1.07], ['gate-guard', 1.20], ['rune-caster', 1.13], ['mage', 1.04], ['stone-guardian', 1.95], ['furnace-warden', 2.15], ['archer', 1.08], ['ashwing', 1], ['veyr', 1.72], ['cinder-demon', 1.12]]) {
  if (requested.size && !requested.has(name)) continue
  const { root, clips } = name === 'ashwing' ? buildDragon() : buildCharacter(name)
  root.scale.setScalar(scale)
  const bytes = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips })
  await writeFile(new URL(name + '.glb', target), Buffer.from(bytes))
}
