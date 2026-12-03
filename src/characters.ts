import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { attachGear } from './gear-view'
import type { Equipment } from './items'

type Pose = { clip: string; time: number }
type Kind = 'novice' | 'gate-guard' | 'mixamo-warrior' | 'rune-caster' | 'mage' | 'archer' | 'stone-guardian' | 'furnace-warden' | 'ashwing' | 'veyr' | 'cinder-demon'
const loader = new GLTFLoader()
const modelFiles = new Map<Kind, Promise<GLTF>>()

export function loadCharacter(kind: Kind, scout = false) {
  let model = modelFiles.get(kind)
  if (!model) {
    model = loader.loadAsync(import.meta.env.BASE_URL + 'models/' + kind + '.glb')
    modelFiles.set(kind, model)
  }
  return model.then(asset => {
    const root = clone(asset.scene)
    if (scout) root.scale.setScalar(0.80)
    root.traverse(node => {
      if (node instanceof THREE.SkinnedMesh) node.frustumCulled = false
    })
    const surfaces = new Map<THREE.Material, THREE.MeshStandardMaterial>()
    root.traverse(node => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return
      node.castShadow = true
      node.receiveShadow = true
      const source = node.material
      if (!surfaces.has(source)) surfaces.set(source, source.clone())
      node.material = surfaces.get(source)!
      if (scout && source.name === 'rust') node.material.color.setHex(0xb68e52)
    })
    const runeGem = root.getObjectByName('RuneGem') ?? null
    const mixer = new THREE.AnimationMixer(root)
    const clips = new Map(asset.animations.map(clip => {
      const action = mixer.clipAction(clip).play()
      action.paused = true
      action.setEffectiveWeight(0)
      return [clip.name, action]
    }))
    const playerModel = kind === 'mixamo-warrior' || kind === 'novice' || kind === 'mage' || kind === 'archer'
    let equip: ((equipment: Equipment) => void) | null = null
    if (playerModel) {
      clips.get('Idle')?.setEffectiveWeight(1)
      mixer.update(0)
      equip = attachGear(root)
    }

    return {
      root,
      runeGem,
      equip,
      pose(pose: Pose, flash: boolean, crucibleCharge = 0) {
        const current = clips.get(pose.clip) ?? clips.get('Cast') ?? clips.get('Idle')
        for (const action of clips.values()) action.setEffectiveWeight(action === current ? 1 : 0)
        if (current) current.time = Math.min(pose.time, current.getClip().duration - 0.00001)
        mixer.update(0)
        surfaces.forEach((surface, source) => {
          const original = source as THREE.MeshStandardMaterial
          surface.emissive.copy(original.emissive)
          surface.emissiveIntensity = original.emissiveIntensity
          if (flash) {
            surface.emissive.setHex(0xf5caa2)
            surface.emissiveIntensity = 0.36
          } else if (original.name === 'fissure') {
            surface.emissiveIntensity += crucibleCharge
          }
        })
      },
      loop(clip: string, time: number) {
        return { clip, time: time % (clips.get(clip)?.getClip().duration ?? 1) }
      },
    }
  })
}
export type Character = Awaited<ReturnType<typeof loadCharacter>>
