import * as THREE from 'three'

export function buildDragon() {
  const root = new THREE.Group()
  root.name = 'Ashwing'
  const joints = {}
  const skin = matte(0x662f2b)
  const shell = matte(0x3c272b)
  const belly = matte(0xa75c43)
  const horn = matte(0xc7a483)
  const dark = matte(0x2d2025)
  const eye = matte(0xffc177)
  eye.emissive.setHex(0xff571d)
  eye.emissiveIntensity = 1.1
  const membrane = matte(0x783b3c)
  membrane.side = THREE.DoubleSide
  const bone = new THREE.IcosahedronGeometry(1, 1)
  const spike = new THREE.ConeGeometry(1, 1, 5)

  function matte(color) {
    return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.88 })
  }
  function hinge(name, parent, position) {
    const joint = new THREE.Bone()
    joint.name = name
    joint.position.set(...position)
    joints[name] = joint
    parent.add(joint)
    return joint
  }
  function piece(parent, geometry, material, position, scale) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(...position)
    mesh.scale.set(...scale)
    parent.add(mesh)
    return mesh
  }
  const solid = (parent, material, position, scale) => piece(parent, bone, material, position, scale)
  function spar(parent, material, a, b, start, end) {
    const from = new THREE.Vector3(...a)
    const to = new THREE.Vector3(...b)
    const span = to.clone().sub(from)
    const mesh = piece(parent, new THREE.CylinderGeometry(end, start, span.length(), 6), material,
      from.lerp(to, 0.5).toArray(), [1, 1, 1])
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.normalize())
  }

  const flight = hinge('Flight', root, [0, 0, 0])
  const body = hinge('Body', flight, [0, 1.22, 0])
  solid(body, skin, [0, 0.01, 0], [0.82, 0.67, 1.48])
  solid(body, shell, [0, 0.30, -0.30], [0.64, 0.51, 1.27])
  solid(body, belly, [0, -0.33, 0.57], [0.62, 0.39, 0.92])
  for (let i = 0; i < 5; i++) {
    piece(body, spike, i % 2 ? shell : horn, [0, 0.74 - i * 0.025, 0.84 - i * 0.47], [0.13, 0.36 - i * 0.035, 0.185]).rotation.x = -0.46
  }

  const neck = hinge('Neck', body, [0, 0.37, 0.91])
  spar(neck, skin, [0, 0, -0.12], [0, 0.55, 0.73], 0.51, 0.32)
  solid(neck, belly, [0, 0.11, 0.40], [0.35, 0.30, 0.49])
  const head = hinge('Head', neck, [0, 0.55, 0.73])
  solid(head, shell, [0, 0.08, 0.10], [0.49, 0.38, 0.53])
  solid(head, skin, [0, -0.025, 0.46], [0.35, 0.23, 0.52])
  const jaw = hinge('Jaw', head, [0, -0.155, 0.09])
  solid(jaw, dark, [0, -0.02, 0.42], [0.34, 0.16, 0.48])
  solid(jaw, belly, [0, -0.09, 0.41], [0.31, 0.125, 0.47])
  for (const sign of [-1, 1]) {
    solid(head, eye, [sign * 0.416, 0.117, 0.37], [0.083, 0.075, 0.12])
    spar(head, horn, [sign * 0.32, 0.25, -0.11], [sign * 0.54, 0.65, -0.57], 0.13, 0.018)
    piece(head, spike, horn, [sign * 0.24, -0.18, 0.56], [0.062, 0.23, 0.052]).rotation.z = Math.PI
    piece(jaw, spike, horn, [sign * 0.255, 0.03, 0.63], [0.048, 0.17, 0.048])
  }
  const tail = hinge('Tail', body, [0, -0.02, -0.97])
  spar(tail, skin, [0, 0, 0.12], [0, -0.16, -1.37], 0.47, 0.30)
  const tip = hinge('TailTip', tail, [0, -0.16, -1.31])
  spar(tip, shell, [0, 0, 0.1], [0, 0.08, -1.41], 0.30, 0.08)
  piece(tip, spike, horn, [0, 0.11, -1.33], [0.115, 0.46, 0.18]).rotation.x = -0.97

  for (const [side, sign] of [['L', -1], ['R', 1]]) {
    const wing = hinge('Wing' + side, body, [sign * 0.56, 0.28, 0.05])
    const points = [[0, 0, 0], [sign * 1.39, 0.41, 0.41], [sign * 3.34, 0.18, -0.18],
      [sign * 2.47, 0.055, -0.75], [sign * 2.20, 0.018, -1.68], [sign * 1.47, 0.002, -1.39],
      [sign * 1.02, 0.015, -2.14], [sign * 0.41, 0.05, -1.31]]
    const home = points[1]
    const sail = new THREE.BufferGeometry()
    const vertices = [0, 2, 3, 4, 5, 6, 7].map((index, i, edge) =>
      [...home, ...points[index], ...points[edge[(i + 1) % edge.length]]]).flat()
    sail.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    sail.computeVertexNormals()
    piece(wing, sail, membrane, [0, 0, 0], [1, 1, 1])
    spar(wing, skin, points[0], home, 0.22, 0.14)
    for (const i of [2, 4, 6, 7]) spar(wing, shell, home, points[i], i === 2 ? 0.13 : 0.065, 0.017)
    solid(wing, skin, home, [0.19, 0.15, 0.20])
    piece(wing, spike, horn, points[2], [0.078, 0.30, 0.079]).rotation.z = -sign * 0.84
    for (const [end, z] of [['Front', 0.77], ['Back', -0.78]]) {
      const leg = hinge('Leg' + side + end, body, [sign * 0.59, -0.27, z])
      solid(leg, skin, [sign * 0.16, -0.29, -0.06], [0.37, 0.47, 0.40])
      solid(leg, shell, [sign * 0.24, -0.63, 0.15], [0.235, 0.34, 0.445])
      for (const x of [-0.11, 0, 0.11]) {
        piece(leg, spike, horn, [sign * 0.24 + x, -0.8, 0.46], [0.062, 0.25, 0.064]).rotation.x = Math.PI / 2
      }
    }
  }

  const fold = { WingL: [0.06, -0.12, -0.38], WingR: [0.06, 0.12, 0.38], Tail: [-0.04, 0.08, 0], TailTip: [0, 0.15, 0] }
  const wings = amount => ({ WingL: [0.12, -0.08, -amount], WingR: [0.12, 0.08, amount] })
  const inhale = { ...wings(0.74), Neck: [-0.36, 0, 0], Head: [-0.15, 0, 0], Jaw: [0.24, 0, 0], Body: [-0.10, 0, 0] }
  const breathe = { ...wings(0.43), Neck: [0.24, 0, 0], Jaw: [0.64, 0, 0], Head: [0.05, 0, 0] }
  const coil = { ...wings(0.54), Tail: [0.03, -0.87, 0.18], TailTip: [0, -0.62, 0], Body: [0, 0.32, 0.07] }
  const lash = { ...wings(0.52), Tail: [0.09, 1.18, 0], TailTip: [0, 0.77, 0], Body: [0, -0.28, -0.075] }
  const takeoff = { ...wings(0.88), Body: [-0.22, 0, 0], Neck: [-0.28, 0, 0], Tail: [0.24, 0, 0] }
  const soar = { ...wings(-0.45), Body: [0.14, 0, 0], Neck: [0.16, 0, 0], Tail: [0.38, 0, 0] }
  const land = { ...wings(0.72), Body: [0.22, 0, 0], Neck: [0.16, 0, 0], Head: [-0.12, 0, 0], Jaw: [0.32, 0, 0] }
  const step = swing => ({
    ...wings(0.47), Body: [0, swing * 0.10, swing * 0.08], Tail: [0.02, swing * 0.30, 0],
    LegLFront: [swing * 0.41, 0, 0], LegRFront: [-swing * 0.41, 0, 0],
    LegLBack: [-swing * 0.33, 0, 0], LegRBack: [swing * 0.33, 0, 0],
  })

  function clip(name, duration, frames) {
    const times = frames.map(([t]) => t * duration)
    const tracks = Object.keys(joints).map(joint => new THREE.QuaternionKeyframeTrack(joint + '.quaternion', times,
      frames.flatMap(([, pose]) => new THREE.Quaternion().setFromEuler(
        new THREE.Euler(...(pose[joint] ?? fold[joint] ?? [0, 0, 0]), 'YXZ')).toArray())))
    tracks.push(new THREE.VectorKeyframeTrack('Flight.position', times, frames.flatMap(([, , height = 0]) => [0, height, 0])))
    return new THREE.AnimationClip(name, duration, tracks)
  }
  return { root, clips: [
    clip('Idle', 2.5, [[0, fold], [0.5, { ...wings(0.47), Neck: [-0.075, 0.06, 0], TailTip: [0, -0.13, 0] }, 0.04], [1, fold]]),
    clip('Run', 0.78, [[0, step(0.85)], [0.25, step(0), 0.075], [0.5, step(-0.85)], [0.75, step(0), 0.075], [1, step(0.85)]]),
    clip('Hit', 0.17, [[0, { ...wings(0.57), Neck: [-0.20, 0, 0.12], Jaw: [0.24, 0, 0] }], [1, fold]]),
    clip('Die', 0.9, [[0, fold], [0.44, { ...wings(0.17), Neck: [0.43, -0.14, 0], Body: [0.05, 0, 0.25] }, -0.29],
      [1, { ...wings(0.07), Neck: [0.60, -0.25, 0], Body: [0.04, 0, 0.45], Jaw: [0.38, 0, 0] }, -0.58]]),
    clip('BreathWindup', 1.36, [[0, fold], [0.49, inhale], [0.88, inhale], [1, breathe]]),
    clip('BreathRelease', 0.42, [[0, breathe], [0.61, breathe], [1, fold]]),
    clip('TailWindup', 1.03, [[0, fold], [0.59, coil], [0.89, coil], [1, lash]]),
    clip('TailRelease', 0.42, [[0, lash], [0.48, lash], [1, fold]]),
    clip('DiveWindup', 1.76, [[0, fold], [0.26, takeoff, 0.27], [0.43, takeoff, 1.68], [0.70, soar, 2.18], [0.86, soar, 1.47], [1, land]]),
    clip('DiveRelease', 0.42, [[0, land], [0.35, land, -0.10], [1, fold]]),
  ] }
}
