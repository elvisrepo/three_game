import {
  AnimationClip, Box3, BufferGeometry, ConeGeometry, DodecahedronGeometry, Float32BufferAttribute, Group,
  Mesh, MeshStandardMaterial, NumberKeyframeTrack, SphereGeometry, Vector3,
} from 'three'

const sphere = new SphereGeometry(1, 18, 12)
const cone = new ConeGeometry(1, 1, 5)
const ivory = new MeshStandardMaterial({ color: 0xf2ece1, roughness: 0.35 })
const silver = new MeshStandardMaterial({ color: 0x627d91, roughness: 0.43, metalness: 0.12 })
const eye = new MeshStandardMaterial({ color: 0x080c12, roughness: 0.22 })
const wolfHide = new MeshStandardMaterial({ color: 0xb8d5ff, roughness: 0.65 })
const sharkHide = new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.40, metalness: 0.08 })

function bone(parent, name, x, y, z) {
  const node = new Group()
  node.name = name
  node.position.set(x, y, z)
  parent.add(node)
  return node
}

function model(group, geometry, material, position, scale, type) {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(...position)
  mesh.scale.set(...scale)
  if (type) mesh.userData.wolfPart = type
  group.add(mesh)
  return mesh
}

function fin(group, a, b, c, thickness) {
  const vertices = [...a, ...b, ...c]
  const inner = a.map((value, axis) => value * 0.49 + b[axis] * 0.31 + c[axis] * 0.20)
  const position = []
  for (const sign of [1, -1]) {
    const point = [inner[0] + thickness * sign, inner[1] + thickness * sign, inner[2]]
    for (const edge of (sign === 1 ? [0, 1, 2] : [2, 1, 0])) {
      position.push(...vertices.slice(edge * 3, edge * 3 + 3), ...vertices.slice(((edge + 1) % 3) * 3, ((edge + 1) % 3) * 3 + 3), ...point)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.computeVertexNormals()
  const mesh = new Mesh(geometry, silver)
  group.add(mesh)
}

function sharkBody(rings) {
  const vertices = []
  const colors = []
  const faces = []
  const sides = 32
  for (const [z, width, height, y] of rings) {
    for (let i = 0; i < sides; i++) {
      const angle = i / sides * Math.PI * 2
      const heightFraction = Math.sin(angle)
      vertices.push(Math.cos(angle) * width, y + heightFraction * height, z)
      const belly = Math.min(1, Math.max(0, (-heightFraction + 0.34) / 0.67))
      colors.push(0.14 + belly * 0.66, 0.24 + belly * 0.55, 0.31 + belly * 0.46)
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side
      const b = ring * sides + (side + 1) % sides
      faces.push(a, b, a + sides, b, b + sides, a + sides)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  return geometry
}

const track = (name, axis, duration, values) =>
  new NumberKeyframeTrack(name + '.rotation[' + axis + ']', values.map((_, i) => i * duration / (values.length - 1)), values)

export function makeSharkRig() {
  const source = new Group()
  const head = bone(source, 'Head', 0, 0, 0.73)
  const jaw = bone(head, 'Jaw', 0, -0.18, 0.08)
  const mid = bone(source, 'Trunk', 0, 0, 0)
  const tail = bone(source, 'Tail', 0, 0, -0.81)
  model(mid, sharkBody([
    [-1.39, 0.055, 0.065, 0], [-1.02, 0.17, 0.17, 0], [-0.57, 0.34, 0.32, 0],
    [0, 0.49, 0.43, 0], [0.38, 0.49, 0.42, -0.01], [0.79, 0.38, 0.33, -0.02],
  ]), sharkHide, [0, 0, 0], [1, 1, 1])
  // These first two meshes are also the bite sockets used by the authored choreography.
  model(head, sharkBody([
    [-0.08, 0.40, 0.33, 0], [0.20, 0.39, 0.27, 0.04], [0.48, 0.30, 0.19, 0.075],
    [0.70, 0.19, 0.12, 0.07], [0.86, 0.055, 0.055, 0.04], [0.90, 0.003, 0.003, 0.04],
  ]), sharkHide, [0, 0, 0], [1, 1, 1])
  model(jaw, sphere, ivory, [0, -0.05, 0.36], [0.295, 0.095, 0.52])
  model(jaw, sphere, eye, [0, 0.025, 0.33], [0.26, 0.027, 0.39])
  for (const side of [-1, 1]) {
    model(head, sphere, eye, [side * 0.31, 0.10, 0.54], [0.061, 0.052, 0.061])
    fin(mid, [side * 0.29, -0.16, 0.43], [side * 1.16, -0.55, -0.54], [side * 0.21, -0.23, -0.32], 0.048)
    for (let i = 0; i < 5; i++) {
      const gill = model(mid, sphere, eye, [side * (0.42 + i * 0.012), -0.03, 0.68 - i * 0.075], [0.014, 0.12, 0.019])
      gill.rotation.x = -0.35
    }
    for (let i = 0; i < 7; i++) {
      const x = side * (0.24 - i * 0.022)
      const z = 0.37 + i * 0.066
      const upper = model(head, cone, ivory, [x, -0.217, z], [0.038, 0.113, 0.038])
      upper.rotation.z = Math.PI
      model(jaw, cone, ivory, [x, 0.057, z - 0.025], [0.035, 0.095, 0.035])
    }
  }
  fin(mid, [0, 0.38, 0.49], [0, 1.15, -0.45], [0, 0.25, -0.67], 0.059)
  model(tail, sharkBody([
    [-1.50, 0.015, 0.022, 0.030], [-1.19, 0.055, 0.084, 0.025], [-0.70, 0.096, 0.115, -0.015],
    [-0.22, 0.15, 0.15, 0], [0.13, 0.236, 0.228, 0],
  ]), sharkHide, [0, 0, 0], [1, 1, 1])
  fin(tail, [0, 0, -0.99], [0, 0.81, -1.77], [0, 0.10, -1.51], 0.036)
  fin(tail, [0, 0, -1.01], [0, -0.58, -1.68], [0, 0.13, -1.43], 0.035)
  const breach = new AnimationClip('Breach', 2, [
    track('Jaw', 'x', 2, [0.04, 0.43, 0.86, 0.5, 0.08, 0.12, 0.05, 0.09, 0.04]),
    track('Head', 'y', 2, [0, 0.10, -0.06, 0.02, 0, -0.21, 0.23, -0.09, 0]),
    track('Tail', 'y', 2, [-0.22, 0.31, -0.19, 0.28, 0.02, 0.33, -0.30, 0.18, 0]),
  ])
  const rockGeometry = new DodecahedronGeometry(1, 1).scale(0.62, 1.48, 0.57).translate(0, 0.88, 0)
  return { source, length: 4.5, breach, swim: null, rockGeometry, rockHeight: 2.36,
    chipGeometry: new DodecahedronGeometry(0.32), bones: { head: 'Head', jaw: 'Jaw', mid: 'Trunk', tail: 'Tail' } }
}

function wire(geometry) {
  const triangles = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  const data = new Float32Array(triangles.attributes.position.count * 3)
  for (let i = 0; i < data.length; i += 9) data[i] = data[i + 4] = data[i + 8] = 1
  triangles.setAttribute('bary', new Float32BufferAttribute(data, 3))
  return triangles
}

export function makeWolfRig() {
  const source = new Group()
  const hide = wire(new SphereGeometry(1, 10, 7))
  const point = wire(cone)
  const chest = bone(source, 'Chest', 0, 0.13, 0.23)
  const pelvis = bone(source, 'Pelvis', 0, 0.06, -0.63)
  const tail = bone(pelvis, 'Tail', 0, 0.12, -0.31)
  const head = bone(chest, 'Head', 0, 0.21, 0.55)
  const jaw = bone(head, 'Jaw', 0, -0.15, 0.26)
  bone(head, 'UpperLip', 0, -0.065, 0.60)
  bone(jaw, 'LowerLip', 0, -0.015, 0.32)
  model(chest, hide, wolfHide, [0, 0, -0.28], [0.33, 0.39, 0.76], 'body')
  model(chest, hide, wolfHide, [0, 0.17, 0.28], [0.29, 0.43, 0.36], 'body').rotation.x = 0.52
  model(pelvis, hide, wolfHide, [0, 0, 0], [0.30, 0.33, 0.37], 'body')
  model(tail, hide, wolfHide, [0, -0.07, -0.30], [0.14, 0.15, 0.43], 'body').rotation.x = -0.20
  model(head, hide, wolfHide, [0, 0, 0.12], [0.25, 0.26, 0.32], 'body')
  model(head, hide, wolfHide, [0, -0.08, 0.44], [0.15, 0.14, 0.24], 'body')
  model(jaw, hide, wolfHide, [0, -0.02, 0.15], [0.15, 0.074, 0.22], 'body')
  const legs = []
  for (const side of [-1, 1]) {
    const ear = model(head, point, wolfHide, [side * 0.15, 0.29, 0.02], [0.13, 0.39, 0.11], 'body')
    ear.rotation.z = -side * 0.22
    model(head, hide, ivory, [side * 0.218, 0.02, 0.26], [0.043, 0.038, 0.062], 'eyes')
    for (const front of [true, false]) {
      const label = (front ? 'Front' : 'Back') + (side === 1 ? 'R' : 'L')
      const leg = bone(front ? chest : pelvis, label, side * 0.22, -0.17, front ? 0.17 : 0.02)
      model(leg, hide, wolfHide, [0, -0.22, 0], [0.122, 0.34, 0.14], 'body')
      const ankle = bone(leg, label + 'Knee', 0, -0.44, front ? 0.02 : -0.11)
      model(ankle, hide, wolfHide, [0, -0.12, 0], [0.075, 0.22, 0.09], 'body')
      bone(ankle, label + 'Paw', 0, -0.31, 0.08)
      model(ankle, hide, wolfHide, [0, -0.29, 0.08], [0.087, 0.072, 0.15], 'body')
      legs.push({ label, sign: side * (front ? 1 : -1), front })
    }
  }
  const run = new AnimationClip('Gallop', 0.66, [
    ...legs.flatMap(({ label, sign }) => [
      track(label, 'x', 0.66, [0.58, 0, -0.70, 0, 0.58].map(value => value * sign)),
      track(label + 'Knee', 'x', 0.66, [0.15, 0.61, 0.11, 0.32, 0.15]),
    ]),
    track('Tail', 'y', 0.66, [0, 0.13, 0, -0.13, 0]),
  ])
  const pounce = new AnimationClip('Pounce', 2, [
    ...legs.map(({ label, front }) => track(label, 'x', 2, front ? [-0.5, -0.95, -1.10, -0.70, -0.34] : [0.12, 0.7, 0.48, -0.4, 0.15])),
    track('Jaw', 'x', 2, [0.06, 0.68, 0.05, 0.09, 0.04]),
    track('Head', 'y', 2, [0, 0.12, 0, -0.20, 0]),
  ])
  return { source, length: 2.45, pounce, run,
    bind: { centre: new Vector3(), fwd: new Vector3(0, 0, 1), scale: 0.55 },
    bones: { head: 'Head', jaw: 'Jaw', upperLip: 'UpperLip', lowerLip: 'LowerLip', chest: 'Chest', pelvis: 'Pelvis',
      tail: 'Tail', pawFL: 'FrontLPaw', pawFR: 'FrontRPaw', pawHL: 'BackLPaw', pawHR: 'BackRPaw' } }
}

export function makeAshwingRig(gltf) {
  const source = new Group()
  const model = gltf.scene
  const box = new Box3().setFromObject(model)
  const size = box.getSize(new Vector3())
  model.position.y -= box.getCenter(new Vector3()).y
  source.add(model)
  const head = model.getObjectByName('Head')
  const jaw = model.getObjectByName('Jaw')
  bone(head, 'UpperLip', 0, 0, 0.49)
  bone(jaw, 'LowerLip', 0, 0, 0.28)
  return { source, wingspan: size.x, length: size.z, idle: null,
    bones: { head: 'Head', jaw: 'Jaw', upperLip: 'UpperLip', lowerLip: 'LowerLip', neck: ['Neck', 'Head'],
      tail: ['Tail', 'TailTip'], wingL: [{ name: 'WingL', gain: 1, lag: 0 }], wingR: [{ name: 'WingR', gain: 1, lag: 0 }] } }
}
