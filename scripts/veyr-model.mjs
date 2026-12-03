import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

const skin = new THREE.MeshStandardMaterial({ name: 'ember skin', color: 0xffffff, vertexColors: true, roughness: 0.75 })
const surface = (name, color, roughness = 0.67, metalness = 0) => new THREE.MeshStandardMaterial({ name, color, roughness, metalness })
const leather = surface('charred leather', 0x241c19, 0.89)
const cloth = surface('ash cloth', 0x202126, 0.94)
const iron = surface('blackened steel', 0x34302e, 0.53, 0.69)
const bronze = surface('antique bronze', 0x806240, 0.48, 0.66)
const trim = surface('raised brass', 0xba975b, 0.46, 0.56)
const horn = surface('horn', 0x252329, 0.52)
const beard = surface('black beard', 0x241a18, 0.89)
const shadow = surface('deep creases', 0x341613, 0.95)
const fissure = new THREE.MeshStandardMaterial({
  name: 'fissure', color: 0xffb655, emissive: 0xff681a, emissiveIntensity: 1.25, roughness: 0.7,
})
const eye = new THREE.MeshStandardMaterial({
  name: 'amber iris', color: 0xffd483, emissive: 0xfb690e, emissiveIntensity: 1.65,
})
const skinBase = new THREE.Color(0x95402f)
const TAU = Math.PI * 2

function mesh(parent, geometry, material, position = [0, 0, 0]) {
  const part = new THREE.Mesh(geometry, material)
  part.position.set(...position)
  parent.add(part)
  return part
}

function ellipse(parent, material, position, scale) {
  const part = mesh(parent, new THREE.SphereGeometry(1, 18, 12), material, position)
  part.scale.set(...scale)
  return part
}

function wire(parent, material, points, radius, closed = false, segments = 20) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)), closed, 'centripetal')
  return mesh(parent, new THREE.TubeGeometry(curve, segments, radius, 7, closed), material)
}

function geometry(positions, indices, colors) {
  const result = new THREE.BufferGeometry()
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (colors) result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  result.setIndex(indices)
  result.computeVertexNormals()
  return result
}

function sectionAt(profile, y) {
  const upper = profile.findIndex(section => section[0] > y)
  if (upper <= 0) return (upper === 0 ? profile[0] : profile.at(-1)).slice(1)
  const lower = profile[upper - 1]
  const higher = profile[upper]
  const t = (y - lower[0]) / (higher[0] - lower[0])
  return [1, 2, 3].map(index => THREE.MathUtils.lerp(lower[index] ?? 0, higher[index] ?? 0, t))
}

function skinLoft(parent, name, profile, relief = () => 0, rows = 26, columns = 34, shading = () => 0, color = skinBase) {
  const positions = []
  const shades = []
  const indices = []
  const tint = new THREE.Color()
  for (let row = 0; row <= rows; row++) {
    const y = THREE.MathUtils.lerp(profile[0][0], profile.at(-1)[0], row / rows)
    const [width, depth, center = 0] = sectionAt(profile, y)
    for (let column = 0; column < columns; column++) {
      const angle = TAU * column / columns
      const x = Math.sin(angle) * width
      const front = Math.cos(angle)
      const pore = 0.56 * Math.sin(71 * y + 39 * x + 2.7 * Math.sin(angle * 9))
        + 0.44 * Math.sin(52 * x - 53 * y + angle * 5)
      const z = center + front * depth + Math.max(0, front) ** 2 * relief(x, y) + pore * 0.0028
      positions.push(x, y, z)
      const mottling = 0.11 * Math.sin(37 * y - 22 * x + front * 2) + 0.075 * pore
      const litFront = Math.max(0, front)
      tint.copy(color).multiplyScalar(0.92 + mottling + (0.18 + shading(x, y)) * litFront ** 2)
      shades.push(tint.r, tint.g, tint.b)
      if (row < rows) {
        const a = row * columns + column
        const b = row * columns + (column + 1) % columns
        indices.push(a, b, a + columns, b, b + columns, a + columns)
      }
    }
  }
  const part = mesh(parent, geometry(positions, indices, shades), skin)
  part.name = name
  return part
}

function plate(parent, name, material, outline, z, bevel = 0.016, depth = 0.028) {
  const shape = new THREE.Shape()
  outline.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y))
  shape.closePath()
  const shapeMesh = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel,
    bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 })
  const result = mesh(parent, shapeMesh, material, [0, 0, z])
  result.name = name
  return result
}

function edgedPlate(parent, name, material, outline, z, bevel = 0.016) {
  plate(parent, name, material, outline, z, bevel)
  const border = new THREE.CurvePath()
  const corners = outline.map(([x, y]) => new THREE.Vector3(x, y, z + 0.041))
  corners.forEach((corner, index) => {
    border.add(new THREE.LineCurve3(corner, corners[(index + 1) % corners.length]))
  })
  mesh(parent, new THREE.TubeGeometry(border, corners.length * 7, 0.008, 6, true), trim)
}

const torso = [
  [-0.225, 0.32, 0.192, -0.04], [-0.13, 0.325, 0.198, -0.038], [0.0, 0.353, 0.214, -0.025],
  [0.16, 0.404, 0.226, -0.021], [0.31, 0.527, 0.253, -0.022], [0.46, 0.599, 0.249, -0.033],
  [0.56, 0.57, 0.208, -0.058], [0.635, 0.43, 0.185, -0.045], [0.69, 0.19, 0.163, -0.035],
  [0.79, 0.158, 0.151, -0.035], [0.85, 0.142, 0.139, -0.03],
]
const bump = (x, y, midX, midY, width, height) => Math.exp(-(((x - midX) / width) ** 2 + ((y - midY) / height) ** 2))

function torsoRelief(x, y) {
  const side = Math.abs(x)
  return 0.135 * bump(side, y, 0.28, 0.415, 0.21, 0.125)
    + 0.065 * bump(side, y, 0.135, 0.245, 0.135, 0.063)
    + 0.072 * bump(side, y, 0.125, 0.122, 0.125, 0.062)
    + 0.060 * bump(side, y, 0.115, 0.002, 0.122, 0.065)
    + 0.045 * bump(side, y, 0.091, -0.106, 0.12, 0.063)
    + 0.036 * bump(side, y, 0.381, 0.155, 0.11, 0.23)
    - 0.023 * bump(x, y, 0, 0.25, 0.023, 0.27)
    - 0.022 * bump(side, y, 0.271, 0.313, 0.173, 0.027)
}

function shadeTorso(x, y) {
  const side = Math.abs(x)
  const incision = 0.105 * bump(x, y, 0, 0.18, 0.043, 0.28)
    + 0.19 * bump(side, y, 0.254, 0.304, 0.204, 0.045)
    + 0.145 * bump(side, y, 0.136, 0.176, 0.114, 0.035)
    + 0.145 * bump(side, y, 0.134, 0.056, 0.109, 0.034)
  return 0.28 * bump(side, y, 0.285, 0.43, 0.20, 0.095) - incision
}

function frontZ(profile, relief, x, y, offset = 0.01) {
  const [width, depth, center = 0] = sectionAt(profile, y)
  const front = Math.sqrt(Math.max(0, 1 - (x / width) ** 2))
  return center + front * depth + relief(x, y) * front ** 2 + offset
}

function chestDetails(chest) {
  const line = (material, points, radius, closed = false) => wire(chest, material,
    points.map(([x, y]) => [x, y, frontZ(torso, torsoRelief, x, y, 0.014)]), radius, closed, points.length * 4)
  const center = 0.335
  const vertices = Array.from({ length: 5 }, (_, i) => {
    const angle = Math.PI / 2 + TAU * i / 5
    return [0.167 * Math.cos(angle), center + 0.169 * Math.sin(angle)]
  })
  line(fissure, Array.from({ length: 30 }, (_, i) => [
    0.173 * Math.cos(TAU * i / 30), center + 0.173 * Math.sin(TAU * i / 30),
  ]), 0.013, true)
  for (let i = 0; i < vertices.length; i++) {
    const [start, end] = [vertices[i], vertices[(i + 2) % 5]]
    const points = Array.from({ length: 7 }, (_, j) => [THREE.MathUtils.lerp(start[0], end[0], j / 6), THREE.MathUtils.lerp(start[1], end[1], j / 6)])
    line(fissure, points, 0.013)
  }
  for (const sign of [-1, 1]) {
    const profile = [
      [[0.14, 0.455], [0.23, 0.48], [0.264, 0.45], [0.33, 0.49], [0.39, 0.508]],
      [[0.165, 0.295], [0.235, 0.302], [0.27, 0.26], [0.331, 0.285], [0.403, 0.265]],
      [[0.092, 0.17], [0.122, 0.108], [0.197, 0.09], [0.206, 0.043]],
    ]
    for (const points of profile) line(skinAccent, points.map(([x, y]) => [x * sign, y]), 0.004)
    line(fissure, [[0.132 * sign, 0.433], [0.19 * sign, 0.472], [0.228 * sign, 0.475]], 0.005)
  }
}

const face = [
  [-0.145, 0.07, 0.079, 0.012], [-0.095, 0.142, 0.126, 0.031], [-0.026, 0.168, 0.15, 0.017],
  [0.065, 0.186, 0.15, 0.006], [0.134, 0.197, 0.154, -0.005], [0.208, 0.183, 0.168, -0.011],
  [0.296, 0.19, 0.164, -0.025], [0.362, 0.13, 0.131, -0.041], [0.408, 0.055, 0.076, -0.050],
]

function faceRelief(x, y) {
  const side = Math.abs(x)
  return 0.102 * bump(x, y, 0, 0.108, 0.045, 0.12)
    + 0.045 * bump(x, y, 0, 0.078, 0.069, 0.034)
    + 0.036 * bump(side, y, 0.132, 0.107, 0.049, 0.047)
    + 0.043 * bump(side, y, 0.088, 0.218 + side * 0.24, 0.077, 0.026)
    - 0.040 * bump(side, y, 0.086, 0.184, 0.062, 0.032)
    + 0.026 * bump(x, y, 0, -0.055, 0.10, 0.037)
    + 0.020 * bump(x, y, 0, 0.021, 0.091, 0.029)
}

function sweptHorn(head, side, demon = false) {
  const points = demon ? [
    [0.137, 0.28, -0.036], [0.23, 0.365, -0.057], [0.287, 0.335, -0.095],
    [0.346, 0.40, -0.13], [0.38, 0.57, -0.18],
  ] : [
    [0.132, 0.295, -0.038], [0.25, 0.44, -0.076], [0.404, 0.469, -0.11],
    [0.54, 0.408, -0.128], [0.648, 0.487, -0.15], [0.692, 0.65, -0.131], [0.646, 0.774, -0.094],
  ]
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(side * x, y, z)))
  const rows = 60
  const sides = 18
  const frames = curve.computeFrenetFrames(rows, false)
  const positions = []
  const indices = []
  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    const center = curve.getPointAt(t)
    const radius = (demon ? 0.094 : 0.133) * (1 - t) ** 0.87 + 0.002
    const ridge = 1 + 0.072 * Math.cos(t * 36 * Math.PI)
    for (let j = 0; j < sides; j++) {
      const angle = j / sides * TAU
      const edge = radius * ridge * (1 + 0.10 * Math.cos(angle * 3 + t * 4))
      const point = center.clone().addScaledVector(frames.normals[i], Math.cos(angle) * edge)
        .addScaledVector(frames.binormals[i], Math.sin(angle) * edge * 0.83)
      positions.push(...point)
      if (i < rows) {
        const a = i * sides + j
        const b = i * sides + (j + 1) % sides
        indices.push(a, b, a + sides, b, b + sides, a + sides)
      }
    }
  }
  const part = mesh(head, geometry(positions, indices), horn)
  part.name = side === 1 ? 'SweptHornR' : 'SweptHornL'
}

function faceDetails(head, demon = false) {
  skinLoft(head, 'Sculpted face', face, faceRelief, 34, 42, (x, y) => {
    const side = Math.abs(x)
    return 0.13 * bump(side, y, 0.145, 0.125, 0.049, 0.023)
      + 0.18 * bump(x, y, 0, 0.099, 0.034, 0.14)
      - 0.26 * bump(side, y, 0.085, 0.17, 0.057, 0.043)
  }, demon ? cinderSkin : skinBase)
  for (const side of [-1, 1]) {
    sweptHorn(head, side, demon)
    const ear = [[0.143, 0.138], [0.247, 0.23], [0.222, 0.102], [0.183, 0.056]].map(([x, y]) => [x * side, y])
    plate(head, 'Pointed ear', shadow, ear, 0.023, 0.014, 0.055)
    wire(head, skinAccent, ear.slice(0, 3).map(([x, y]) => [x, y, 0.073]), 0.012)
    const eyeSocket = ellipse(head, shadow, [side * 0.084, 0.181, 0.139], [0.066, 0.032, 0.033])
    eyeSocket.rotation.z = side * 0.22
    const iris = ellipse(head, eye, [side * 0.087, 0.182, 0.165], [0.048, 0.013, 0.018])
    iris.rotation.z = side * 0.22
    ellipse(head, horn, [side * 0.088, 0.181, 0.183], [0.009, 0.011, 0.003])
    const brow = [[0.028, 0.20], [0.063, 0.204], [0.106, 0.233], [0.145, 0.233], [0.169, 0.211]]
    wire(head, skinAccent, brow.map(([x, y]) => [side * x, y, frontZ(face, faceRelief, x, y, 0.006)]), 0.024)
    ellipse(head, shadow, [side * 0.036, 0.067, 0.222], [0.017, 0.007, 0.009])
    wire(head, shadow, [[side * 0.076, 0.016, 0.176], [side * 0.058, 0.025, 0.189], [0, 0.020, 0.192]], 0.006)
  }
  if (demon) {
    const mouth = [[-0.099, 0.048], [-0.070, 0.075], [0.049, 0.07], [0.102, 0.041], [0.073, -0.056],
      [0.018, -0.111], [-0.051, -0.094], [-0.085, -0.031]]
    plate(head, 'Snarl', shadow, mouth, 0.188, 0.016, 0.036)
    for (const side of [-1, 1]) {
      const tusk = mesh(head, new THREE.ConeGeometry(0.017, 0.091, 9), boneIvory, [side * 0.062, 0.019, 0.23])
      tusk.rotation.z = Math.PI + side * 0.22
      const tooth = mesh(head, new THREE.ConeGeometry(0.013, 0.049, 8), boneIvory, [side * 0.043, -0.046, 0.225])
      tooth.rotation.z = -side * 0.18
    }
    return
  }
  plate(head, 'Pointed beard', beard, [[-0.109, -0.021], [-0.067, -0.043], [0, -0.036], [0.069, -0.043],
    [0.111, -0.021], [0.075, -0.14], [0, -0.204], [-0.077, -0.142]], 0.124, 0.023, 0.043)
  for (let i = -3; i <= 3; i++) {
    wire(head, skinAccent, [[i * 0.023, -0.057, 0.177], [i * 0.016, -0.105, 0.175], [i * 0.008, -0.152, 0.168]], 0.003)
  }
}

const skinAccent = surface('burnished skin ridge', 0x76352a, 0.8)
const boneIvory = surface('scorched ivory', 0xbb9b6d, 0.78)
const cinderSkin = new THREE.Color(0x966345)

function shoulderArmor(arm, side) {
  const plates = [
    [[-0.218, 0.165], [-0.119, 0.216], [0.147, 0.212], [0.263, 0.143], [0.289, 0.047], [0.147, -0.02], [-0.206, 0.029]],
    [[-0.16, 0.036], [0.263, 0.095], [0.32, 0.025], [0.222, -0.089], [-0.16, -0.067]],
    [[-0.14, -0.037], [0.265, 0.005], [0.315, -0.074], [0.206, -0.166], [-0.119, -0.136]],
  ]
  const assembly = new THREE.Group()
  assembly.position.set(side * 0.045, 0.045, 0.04)
  assembly.rotation.y = side * 0.25
  arm.add(assembly)
  // A shallow shell gives the top plate depth from the isometric camera.
  const shell = ellipse(assembly, bronze, [side * 0.04, 0.105, -0.014], [0.294, 0.159, 0.249])
  shell.rotation.z = side * -0.15
  for (let i = plates.length - 1; i >= 0; i--) {
    edgedPlate(assembly, 'Layered pauldron', bronze, plates[i].map(([x, y]) => [side * x, y]), 0.18 + (2 - i) * 0.029)
  }
  for (const x of [-0.128, 0.173]) ellipse(assembly, trim, [side * x, 0.123, 0.274], [0.042, 0.042, 0.023])
  wire(assembly, trim, [[-0.077 * side, 0.124, 0.279], [0.01 * side, 0.17, 0.279], [0.112 * side, 0.121, 0.279],
    [0.014 * side, 0.07, 0.279], [-0.077 * side, 0.124, 0.279]], 0.008)
  edgedPlate(assembly, 'Collar guard', iron, [[-0.221, 0.108], [-0.209, 0.331], [-0.151, 0.288], [-0.147, 0.122]]
    .map(([x, y]) => [side * x, y]), 0.144, 0.012)
}

function band(parent, material, center, radius, depth, height, segments = 32) {
  const part = mesh(parent, new THREE.CylinderGeometry(radius, radius, height, segments), material, center)
  part.scale.z = depth
  return part
}

function buildArm(arm, forearm, hand, side) {
  skinLoft(arm, 'Upper arm', [
    [-0.453, 0.11, 0.109, -0.012], [-0.36, 0.139, 0.126, 0.01], [-0.27, 0.188, 0.153, 0.026],
    [-0.18, 0.197, 0.181, 0.015], [-0.065, 0.222, 0.215, -0.017], [0.09, 0.183, 0.171, -0.02], [0.17, 0.07, 0.08, -0.02],
  ], (x, y) => 0.028 * bump(x, y, 0, -0.25, 0.09, 0.104))
  shoulderArmor(arm, side)
  skinLoft(forearm, 'Forearm', [
    [-0.415, 0.083, 0.082], [-0.33, 0.105, 0.104], [-0.235, 0.127, 0.134, 0.004],
    [-0.12, 0.163, 0.141, 0.014], [0, 0.126, 0.118, 0.003], [0.075, 0.114, 0.12],
  ])
  band(forearm, iron, [0, -0.27, 0], 0.132, 1, 0.22)
  band(forearm, bronze, [0, -0.17, 0], 0.152, 1, 0.043)
  band(forearm, trim, [0, -0.356, 0], 0.136, 0.94, 0.033)
  edgedPlate(forearm, 'Engraved bracer', bronze, [[-0.135, -0.323], [-0.163, -0.146], [-0.057, -0.107],
    [0, -0.061], [0.064, -0.112], [0.157, -0.15], [0.128, -0.32]], 0.13)
  ellipse(forearm, trim, [0, -0.228, 0.179], [0.038, 0.055, 0.018])
  skinLoft(hand, 'Palm', [
    [-0.142, 0.086, 0.056, 0.027], [-0.103, 0.116, 0.069, 0.026],
    [-0.053, 0.107, 0.071, 0.01], [0.02, 0.081, 0.075, 0.0],
  ], () => 0, 15, 24)
  for (const [i, length] of [0.092, 0.13, 0.14, 0.105].entries()) {
    const x = (i - 1.5) * 0.050
    wire(hand, skinAccent, [[x, -0.11, 0.045], [x * 1.09, -0.11 - length * 0.58, 0.064],
      [x * 1.15, -0.105 - length, 0.091]], 0.023, false, 12)
    ellipse(hand, horn, [x * 1.15, -0.117 - length, 0.101], [0.017, 0.028, 0.018])
  }
  wire(hand, skinAccent, [[-side * 0.069, -0.045, 0.031], [-side * 0.128, -0.088, 0.05],
    [-side * 0.119, -0.148, 0.098]], 0.031)
}

function buildWaist(hips, cape) {
  const wrap = mesh(hips, new THREE.CylinderGeometry(0.37, 0.43, 0.43, 32), cloth, [0, -0.20, -0.018])
  wrap.scale.z = 0.70
  const belt = band(hips, leather, [0, 0.015, 0], 0.396, 0.691, 0.145)
  belt.rotation.z = -0.06
  for (const y of [-0.046, 0.081]) {
    const edge = band(hips, bronze, [0, y, 0], 0.402, 0.708, 0.016)
    edge.rotation.z = -0.06
  }
  edgedPlate(hips, 'Belt buckle', iron, [[-0.125, 0.075], [-0.076, 0.118], [0.078, 0.118], [0.125, 0.056],
    [0.098, -0.023], [0, -0.072], [-0.098, -0.023]], 0.278)
  ellipse(hips, trim, [0, 0.037, 0.331], [0.05, 0.06, 0.025])
  for (const side of [-1, 1]) {
    const pieces = [
      [[0.1, -0.06], [0.33, -0.03], [0.391, -0.15], [0.34, -0.49], [0.26, -0.56], [0.125, -0.42]],
      [[0.16, -0.2], [0.335, -0.16], [0.357, -0.28], [0.29, -0.57], [0.218, -0.64], [0.148, -0.51]],
    ]
    pieces.forEach((outline, i) => edgedPlate(hips, 'Layered tasset', i ? iron : leather,
      outline.map(([x, y]) => [side * x, y]), 0.225 + i * 0.045, 0.013))
    for (let i = 0; i < 7; i++) {
      const t = i / 6
      const chain = mesh(hips, new THREE.TorusGeometry(0.033, 0.009, 6, 14), iron, [
        side * (0.397 - 0.207 * t), -0.095 - 0.32 * t + 0.042 * Math.sin(t * Math.PI), 0.274 + t * 0.056,
      ])
      chain.scale.y = 1.45
      chain.rotation.z = -side * 0.44
      if (i % 2) chain.rotation.y = 1.14
    }
    for (const x of [0.178, 0.305]) ellipse(hips, bronze, [side * x, -0.094, 0.294], [0.031, 0.031, 0.022])
  }
  plate(hips, 'Front black skirt', cloth, [[-0.165, -0.09], [0.167, -0.09], [0.157, -0.64], [0.071, -0.86],
    [-0.066, -0.904], [-0.153, -0.75]], 0.278, 0.022)
  edgedPlate(hips, 'Front waist plate', iron, [[-0.152, -0.103], [0.155, -0.103], [0.13, -0.38],
    [0, -0.511], [-0.125, -0.39]], 0.31)
  for (const side of [-1, 1]) {
    wire(hips, bronze, [[side * 0.116, -0.46, 0.32], [side * 0.083, -0.67, 0.321], [side * 0.05, -0.83, 0.32]], 0.006)
  }
  const back = plate(cape, 'Torn mantle', cloth, [[-0.375, 0.015], [0.369, 0.015], [0.405, -0.55],
    [0.35, -1.18], [0.14, -1.12], [-0.04, -1.27], [-0.16, -1.15], [-0.342, -1.19], [-0.402, -0.67]], -0.032, 0.022)
  back.rotation.x = 0.1
  for (const side of [-1, 1]) {
    wire(cape, bronze, [[side * 0.313, 0, -0.058], [side * 0.342, -0.455, -0.114],
      [side * 0.301, -0.985, -0.14]], 0.008)
  }
}

function buildLeg(thigh, shin, foot) {
  skinLoft(thigh, 'Thigh', [
    [-0.575, 0.126, 0.126, 0.021], [-0.47, 0.155, 0.149, 0.013], [-0.32, 0.2, 0.17, -0.024],
    [-0.16, 0.215, 0.176, -0.029], [-0.014, 0.185, 0.171, -0.012],
  ], (x, y) => 0.045 * bump(x, y, 0.065, -0.285, 0.124, 0.15))
  skinLoft(shin, 'Calf', [
    [-0.55, 0.09, 0.09], [-0.40, 0.103, 0.112], [-0.19, 0.139, 0.131, -0.046],
    [-0.018, 0.123, 0.122, 0.023], [0.063, 0.112, 0.111, 0.022],
  ])
  const bootCuff = mesh(shin, new THREE.CylinderGeometry(0.154, 0.106, 0.44, 18), leather, [0, -0.322, 0.0])
  bootCuff.scale.z = 1.03
  edgedPlate(shin, 'Greave', iron, [[-0.092, -0.53], [-0.15, -0.174], [-0.17, -0.098],
    [0, -0.016], [0.165, -0.103], [0.14, -0.174], [0.089, -0.538]], 0.113)
  wire(shin, bronze, [[0, -0.062, 0.162], [0, -0.278, 0.168], [0, -0.485, 0.163]], 0.012)
  ellipse(foot, leather, [0, -0.039, 0.086], [0.146, 0.073, 0.232])
  ellipse(foot, iron, [0, -0.025, 0.088], [0.134, 0.084, 0.207])
  for (let toe = 0; toe < 3; toe++) {
    const x = (toe - 1) * 0.066
    ellipse(foot, skinAccent, [x, -0.037, 0.251 - Math.abs(x) * 0.2], [0.036, 0.037, 0.073])
    ellipse(foot, horn, [x, -0.033, 0.302 - Math.abs(x) * 0.2], [0.019, 0.014, 0.032])
  }
}

function batchJointMeshes(parent) {
  const batches = new Map()
  for (const child of [...parent.children]) {
    if (!child.isMesh) {
      batchJointMeshes(child)
      continue
    }
    if (child.name.startsWith('SweptHorn')) continue
    const group = batches.get(child.material) ?? []
    group.push(child)
    batches.set(child.material, group)
  }
  for (const [material, group] of batches) {
    if (group.length < 2) continue
    const mixedIndices = group.some(part => !part.geometry.index)
    const geometries = group.map(part => {
      part.updateMatrix()
      const copy = mixedIndices && part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone()
      return copy.applyMatrix4(part.matrix)
    })
    const combined = mergeGeometries(geometries)
    for (const geometry of geometries) geometry.dispose()
    if (!combined) continue
    const batched = mesh(parent, mixedIndices ? mergeVertices(combined) : combined, material)
    batched.name = material.name
    if (mixedIndices) combined.dispose()
    for (const part of group) {
      part.removeFromParent()
      part.geometry.dispose()
    }
  }
}

function clearRigMeshes(root) {
  const base = []
  root.traverse(node => { if (node.isMesh) base.push(node) })
  for (const part of base) {
    part.removeFromParent()
    part.geometry.dispose()
  }
}

export function sculptVeyr(root, joints) {
  clearRigMeshes(root)
  const { Hips: hips, Chest: chest, Head: head, Cape: cape } = joints
  hips.position.y = 1.18
  chest.position.y = 0.18
  head.position.set(0, 0.845, 0.027)
  cape.position.set(0, 0.51, -0.28)
  skinLoft(chest, 'Sculpted torso', torso, torsoRelief, 61, 66, shadeTorso)
  chestDetails(chest)
  faceDetails(head)
  buildWaist(hips, cape)
  for (const [name, side] of [['R', 1], ['L', -1]]) {
    const arm = joints['Arm' + name]
    const forearm = joints['Elbow' + name]
    const hand = joints['Hand' + name]
    const thigh = joints['Leg' + name]
    const shin = joints['Knee' + name]
    const foot = joints['Boot' + name]
    arm.position.set(side * 0.564, 0.522, -0.037)
    forearm.position.y = -0.422
    hand.position.y = -0.385
    thigh.position.set(side * 0.211, -0.015, -0.013)
    shin.position.y = -0.546
    foot.position.y = -0.524
    buildArm(arm, forearm, hand, side)
    buildLeg(thigh, shin, foot)
  }
  batchJointMeshes(root)
}

const membrane = new THREE.MeshStandardMaterial({
  name: 'strained wing membrane', color: 0xffffff, vertexColors: true, roughness: 0.83, side: THREE.DoubleSide,
})
const rib = surface('wing knuckle and tendon', 0x37201b, 0.83)
const wingWarmth = new THREE.Color(0x9a5131)
const wingSoot = new THREE.Color(0x2c171b)
const emberCloth = surface('charred red linen', 0x603024, 0.94)
const tailFire = new THREE.MeshStandardMaterial({
  name: 'tail ember', color: 0xff7430, emissive: 0xff3a0c, emissiveIntensity: 1.36, roughness: 0.65,
})

function wingMembrane(wing, side) {
  const root = new THREE.Vector3()
  const tips = [
    [0.16, -0.66, -0.3], [0.85, -0.77, -0.39], [1.48, -0.59, -0.42],
    [1.99, -0.23, -0.46], [2.29, 0.29, -0.34], [1.82, 0.82, -0.18], [1.31, 1.03, -0.095],
  ].map(([x, y, z]) => new THREE.Vector3(side * x, y, z))
  const joints = tips.map((tip, index) => new THREE.Vector3(side * (0.41 + index * 0.062),
    0.22 + index * 0.091, -0.10).lerp(tip, 0.16))
  const ribs = tips.map((tip, i) => new THREE.CatmullRomCurve3([root, joints[i], tip]))
  const positions = []
  const shades = []
  const indices = []
  const rows = 20
  const cols = 13
  const tint = new THREE.Color()
  for (let panel = 0; panel < tips.length - 1; panel++) {
    const start = positions.length / 3
    for (let row = 0; row <= rows; row++) {
      const t = Math.max(0.003, row / rows)
      const left = ribs[panel].getPoint(t)
      const right = ribs[panel + 1].getPoint(t)
      for (let col = 0; col <= cols; col++) {
        const f = col / cols
        const belly = Math.sin(f * Math.PI)
        const point = left.clone().lerp(right, f).multiplyScalar(1 - belly * 0.17 * t ** 5)
        point.z -= 0.18 * belly * Math.sin(t * Math.PI)
        positions.push(...point)
        const mottling = 0.08 * Math.sin(point.y * 34 + point.z * 20 + Math.sin(point.x * 17))
        const veins = (0.5 + 0.5 * Math.cos(f * 30 + t * 3)) ** 8 * 0.09
        const light = THREE.MathUtils.clamp(0.36 + 0.51 * belly * Math.sin(t * 2.52) + mottling - veins, 0, 1)
        tint.copy(wingSoot).lerp(wingWarmth, light)
        shades.push(tint.r, tint.g, tint.b)
        if (row < rows && col < cols) {
          const a = start + row * (cols + 1) + col
          indices.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1)
        }
      }
    }
  }
  mesh(wing, geometry(positions, indices, shades), membrane).name = 'Wing membrane'
  for (const [i, path] of ribs.entries()) {
    const points = path.getPoints(7).map(point => point.toArray())
    wire(wing, rib, points, i === ribs.length - 1 ? 0.054 : 0.023, false, 17)
    if (i > 0) {
      const tip = tips[i]
      ellipse(wing, horn, [tip.x, tip.y, tip.z], [0.025, 0.042, 0.028])
    }
  }
  ellipse(wing, boneIvory, [...tips.at(-1)], [0.046, 0.073, 0.036]).rotation.z = -side * 0.47
}

function cinderArm(arm, elbow, hand, side) {
  skinLoft(arm, 'Cinder upper arm', [
    [-0.44, 0.103, 0.08], [-0.30, 0.142, 0.124], [-0.19, 0.176, 0.138, 0.026], [-0.055, 0.176, 0.147], [0.1, 0.096, 0.086],
  ], (x, y) => 0.049 * bump(x, y, 0, -0.19, 0.089, 0.14), 22, 26, shadeTorso, cinderSkin)
  skinLoft(elbow, 'Cinder forearm', [
    [-0.365, 0.075, 0.058], [-0.29, 0.087, 0.076], [-0.13, 0.134, 0.107], [0.055, 0.099, 0.087],
  ], () => 0, 15, 24, () => 0, cinderSkin)
  skinLoft(hand, 'Clawed palm', [[-0.12, 0.08, 0.065, 0.018], [-0.067, 0.093, 0.062], [0.025, 0.071, 0.063]],
    () => 0, 11, 20, () => 0, cinderSkin)
  for (let i = -1; i <= 1; i++) {
    wire(hand, rib, [[i * 0.057, -0.075, 0.02], [i * 0.075, -0.153, 0.046],
      [i * 0.076, -0.202 + Math.abs(i) * 0.025, 0.086]], 0.022)
    const claw = mesh(hand, new THREE.ConeGeometry(0.021, 0.076, 8), boneIvory,
      [i * 0.076, -0.224 + Math.abs(i) * 0.025, 0.102])
    claw.rotation.set(0.55, 0, Math.PI)
  }
  wire(hand, rib, [[-side * 0.054, -0.038, 0.02], [-side * 0.11, -0.086, 0.041], [-side * 0.113, -0.133, 0.069]], 0.024)
}

export function sculptCinderDemon(root, joints) {
  clearRigMeshes(root)
  const { Hips: hips, Chest: chest, Head: head, Tail: tail, TailTip: tip } = joints
  hips.position.y = 1.22
  chest.position.y = 0.16
  head.position.set(0, 0.76, 0.05)
  skinLoft(chest, 'Cinder torso', torso.map(([y, width, depth, z]) => [y * 0.91, width * 0.89, depth * 0.95, z]),
    torsoRelief, 47, 50, shadeTorso, cinderSkin)
  faceDetails(head, true)
  band(hips, leather, [0, 0.015, 0], 0.37, 0.68, 0.075)
  ellipse(hips, bronze, [0, 0.013, 0.25], [0.117, 0.044, 0.02])
  for (const side of [-1, 1]) {
    const name = side === 1 ? 'R' : 'L'
    const arm = joints['Arm' + name]
    const elbow = joints['Elbow' + name]
    const hand = joints['Hand' + name]
    const leg = joints['Leg' + name]
    const knee = joints['Knee' + name]
    const foot = joints['Boot' + name]
    arm.position.set(side * 0.477, 0.421, -0.019)
    elbow.position.y = -0.38
    hand.position.y = -0.32
    leg.position.set(side * 0.205, -0.013, 0.013)
    knee.position.set(0, -0.49, 0.015)
    foot.position.set(0, -0.545, -0.12)
    cinderArm(arm, elbow, hand, side)
    skinLoft(leg, 'Cinder thigh', [[-0.52, 0.122, 0.101], [-0.38, 0.147, 0.129],
      [-0.23, 0.183, 0.153, 0.022], [0.03, 0.153, 0.144]], torsoRelief, 21, 27, shadeTorso, cinderSkin)
    skinLoft(knee, 'Cinder shin', [[-0.56, 0.07, 0.092, -0.117], [-0.33, 0.109, 0.12, -0.085],
      [-0.17, 0.122, 0.112, -0.062], [0.082, 0.096, 0.102]], () => 0, 19, 25, () => 0, cinderSkin)
    ellipse(foot, skinAccent, [0, -0.059, 0.035], [0.106, 0.09, 0.107])
    for (let toe = -1; toe <= 1; toe++) {
      const x = toe * 0.061
      wire(foot, skinAccent, [[x * 0.66, -0.078, 0.051], [x, -0.097, 0.119],
        [x * 1.25, -0.103, 0.192 - Math.abs(toe) * 0.026]], 0.031)
      const claw = mesh(foot, new THREE.ConeGeometry(0.02, 0.073, 9), horn,
        [x * 1.25, -0.111, 0.209 - Math.abs(toe) * 0.027])
      claw.rotation.x = Math.PI / 2 + 0.24
    }
    const skirt = plate(hips, 'Torn red war cloth', emberCloth, [
      [side * 0.045, -0.025], [side * 0.31, -0.04], [side * 0.354, -0.422],
      [side * 0.282, -0.384], [side * 0.217, -0.575], [side * 0.144, -0.452],
    ], 0.259, 0.014, 0.062)
    skirt.rotation.x = 0.19
    wingMembrane(joints['Wing' + name], side)
    for (let index = 0; index < 4; index++) {
      const spike = mesh(chest, new THREE.ConeGeometry(0.045, 0.18 - 0.015 * index, 8),
        horn, [side * (0.15 + 0.075 * index), 0.51 - index * 0.022, -0.178 - index * 0.013])
      spike.rotation.set(-0.49, 0, -side * (0.30 + index * 0.14))
    }
  }
  wire(tail, rib, [[0, 0, 0], [0.07, -0.18, -0.20], [0.13, -0.35, -0.46], [0.08, -0.46, -0.72]], 0.065)
  wire(tip, rib, [[0, 0, 0], [-0.07, -0.09, -0.19], [-0.20, 0.03, -0.35], [-0.26, 0.17, -0.46]], 0.043)
  const outerFlame = [[0.015, 0], [0.061, 0.09], [0.065, 0.16], [0.042, 0.26], [0.028, 0.35], [0, 0.43]]
  const flame = mesh(tip, new THREE.LatheGeometry(outerFlame.map(([r, y]) => new THREE.Vector2(r, y)), 14),
    tailFire, [-0.26, 0.148, -0.46])
  flame.rotation.z = -0.31
  const core = mesh(tip, new THREE.LatheGeometry(outerFlame.map(([r, y]) => new THREE.Vector2(r * 0.60, y * 0.64)), 12),
    fissure, [-0.272, 0.164, -0.417])
  core.rotation.z = -0.38
  batchJointMeshes(root)
}
