import { execFileSync } from 'node:child_process'
import { resolveObjectURL } from 'node:buffer'
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

const input = process.argv[2]
if (!input) throw new Error('Pass the directory containing idle.fbx, run.fbx, attack.fbx, hit.fbx, and death.fbx.')

const work = mkdtempSync(join(tmpdir(), 'floodgate-warrior-'))
process.on('exit', () => rmSync(work, { recursive: true, force: true }))

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend?.()
  }
}

// The exporter draws into a canvas to encode textures. Use ImageMagick for that operation in Node.
globalThis.HTMLImageElement = class {
  constructor(path, width, height) {
    Object.assign(this, { path, width, height })
  }
}
globalThis.OffscreenCanvas = class {
  getContext() {
    return {
      translate() {},
      scale: (_x, y) => { this.flip = y < 0 },
      drawImage: image => { this.image = image },
    }
  }

  async convertToBlob({ type, quality }) {
    const args = ['-limit', 'thread', '2', this.image.path, '-resize', this.width + 'x' + this.height + '!']
    if (this.flip) args.push('-flip')
    if (this.image.invertGreen) args.push('-channel', 'G', '-negate', '+channel')
    if (quality) args.push('-quality', String(Math.round(quality * 100)))
    const output = this.image.path + (type === 'image/jpeg' ? '.jpg' : '.png')
    execFileSync('magick', [...args, output], { stdio: 'inherit' })
    const bytes = readFileSync(output)
    return new Blob([bytes], { type })
  }
}

const embedded = new Map()
const manager = new THREE.LoadingManager()
manager.addHandler(/./, {
  setPath(path) { this.path = path; return this },
  load(url) {
    const texture = new THREE.Texture()
    embedded.set(texture, url)
    return texture
  },
})
const loader = new FBXLoader(manager)
const fbx = async name => loader.parse(Uint8Array.from(await readFile(join(input, name + '.fbx'))).buffer, '')
const model = await fbx('idle')
const source = { idle: model.animations[0] }
for (const name of ['run', 'attack', 'hit', 'death']) source[name] = (await fbx(name)).animations[0]

async function loadTexture(texture, mimeType, invertGreen = false) {
  if (!texture) return null
  if (texture.image) return texture
  const url = embedded.get(texture)
  const blob = resolveObjectURL(url)
  if (!blob) throw new Error('Expected an embedded FBX texture for ' + texture.name)
  const bytes = Buffer.from(await blob.arrayBuffer())
  URL.revokeObjectURL(url)
  const path = join(work, texture.uuid)
  writeFileSync(path, bytes)
  const info = path + '.size'
  const fd = openSync(info, 'w')
  try {
    execFileSync('magick', ['identify', '-ping', '-format', '%w %h', path], { stdio: ['ignore', fd, 'inherit'] })
  } finally {
    closeSync(fd)
  }
  const [width, height] = readFileSync(info, 'utf8').split(' ').map(Number)
  const scale = Math.min(1, 1024 / Math.max(width, height))
  texture.image = new HTMLImageElement(path, Math.round(width * scale), Math.round(height * scale))
  texture.image.invertGreen = invertGreen
  texture.userData.mimeType = mimeType
  return texture
}

const materials = new Map()
const animatedNodes = new Map()
for (const animation of Object.values(source)) {
  for (const track of animation.tracks) {
    const { nodeName } = THREE.PropertyBinding.parseTrackName(track.name)
    if (animatedNodes.has(nodeName)) continue
    const node = THREE.PropertyBinding.findNode(model, nodeName)
    if (!node) throw new Error('Missing target joint ' + nodeName)
    animatedNodes.set(nodeName, node)
  }
}

// Preserve the source FBX bindings. Repeated names include parent bones that already
// inherit the transform, so writing the same key to each copy can apply it twice.
const jointCounts = new Map()
model.traverse(node => {
  if (node.isMesh) materials.set(node.material, null)
  if (!node.isBone) return
  const name = node.name
  const index = jointCounts.get(name) ?? 0
  node.name = name + '_' + index
  jointCounts.set(name, index + 1)
})
for (const material of materials.keys()) {
  materials.set(material, new THREE.MeshStandardMaterial({
    name: material.name,
    color: material.color,
    map: await loadTexture(material.map, 'image/jpeg'),
    // These meshes have no tangents. Bake the glTF green-channel conversion during encoding.
    normalMap: await loadTexture(material.normalMap, 'image/png', true),
    normalScale: new THREE.Vector2(1, -1),
    roughness: 0.78,
    metalness: 0.10,
  }))
}
model.traverse(node => { if (node.isMesh) node.material = materials.get(node.material) })

function clip(name, original, mapTime = time => time) {
  const tracks = original.tracks.map(track => {
    const [bone, property] = track.name.split('.')
    const copy = track.clone()
    copy.name = animatedNodes.get(bone).name + '.' + property
    copy.times = copy.times.map(mapTime)
    if (bone === 'mixamorigHips' && property === 'position') {
      for (let index = 0; index < copy.values.length; index += 3) {
        copy.values[index] = copy.values[0]
        copy.values[index + 2] = copy.values[2]
      }
    }
    return copy
  })
  return new THREE.AnimationClip(name, -1, tracks)
}

// The supplied strike reaches the target at 0.60 s. Move that key to the gameplay impact tick.
function strike(name, contact, end) {
  const originalContact = 0.60
  return clip(name, source.attack, time => time <= originalContact
    ? time * contact / originalContact
    : contact + (time - originalContact) * (end - contact) / (source.attack.duration - originalContact))
}

const idle = clip('Idle', source.idle)
const clips = [
  idle,
  clip('Run', source.run),
  strike('Attack', 0.20, 0.44),
  strike('Cleave', 0.25, 0.55),
  clip('Hit', source.hit, time => time * 0.17 / source.hit.duration),
  clip('Die', source.death, time => time * 1.15 / source.death.duration),
]

// Use the idle pose to build a short off-hand cast.
const mixer = new THREE.AnimationMixer(model)
mixer.clipAction(idle).play()
mixer.update(0)
model.updateMatrixWorld(true)

const bone = name => animatedNodes.get('mixamorig' + name)
const worldPoint = name => bone(name).getWorldPosition(new THREE.Vector3())

const castTracks = idle.tracks.map(track => {
  const size = track.getValueSize()
  const neutral = Array.from(track.values.slice(0, size))
  const peak = neutral.slice()
  const name = track.name.split('.')[0].replace(/_\d+$/, '')
  if (name === 'mixamorigLeftArm' && track.name.endsWith('.quaternion')) {
    const forearm = bone('LeftForeArm')
    const upperArm = bone('LeftArm')
    const parentRotation = upperArm.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
    const armDirection = forearm.getWorldPosition(new THREE.Vector3()).sub(worldPoint('LeftArm')).normalize()
    const delta = new THREE.Quaternion().setFromUnitVectors(
      armDirection.applyQuaternion(parentRotation),
      new THREE.Vector3(0.22, 0.12, 1).normalize().applyQuaternion(parentRotation),
    )
    delta.multiply(new THREE.Quaternion().fromArray(neutral)).toArray(peak)
  }
  return new track.constructor(track.name, [0, 0.19, 0.32, 0.49], [...neutral, ...peak, ...peak, ...neutral])
})
clips.push(new THREE.AnimationClip('Cast', 0.49, castTracks))
mixer.stopAllAction()
model.scale.setScalar(0.01)
const glb = await new GLTFExporter().parseAsync(model, { binary: true, animations: clips })
await writeFile(new URL('../public/models/mixamo-warrior.glb', import.meta.url), Buffer.from(glb))
