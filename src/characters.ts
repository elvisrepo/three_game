import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { attachGear } from './gear-view'
import type { Equipment } from './items'
import type { EnemyKind } from './world'

type Pose = { clip: string; time: number }
type Kind = 'novice' | 'gate-guard' | 'mixamo-warrior' | 'rune-caster' | 'mage' | 'archer' | 'stone-guardian' | 'furnace-warden' | 'ashwing' | 'veyr' | 'cinder-demon' | 'storm-dragon'
const enemyModels: Record<EnemyKind, Kind> = {
  guard: 'gate-guard', scout: 'gate-guard', caster: 'rune-caster', guardian: 'stone-guardian',
  warden: 'furnace-warden', dragon: 'ashwing', veyr: 'veyr', demon: 'cinder-demon',
}

export function loadEnemyCharacter(kind: EnemyKind) {
  return loadCharacter(enemyModels[kind], kind === 'scout')
}

const dragonPoses: Record<string, readonly [source: string, speed: number]> = {
  Idle: ['Idle1_Base', 1],
  Run: ['Run1A', 1.18],
  Dodge: ['AurelionSol_dashing_IN.anm', 1.3],
  Flight: ['AurelionSol_dashing_IN.anm', 1.0],
  Attack: ['AurelionSol_Attack1.anm', 2.5],
  Cleave: ['AurelionSol_Attack2.anm', 2.5],
  Cast: ['Spell3', 2.2],
  QuickCast: ['AurelionSol_Spell1_newtst.anm', 1.5],
  ThrowCast: ['Spell4', 2.5],
  GroundCast: ['Spell3', 2.2],
  Channel: ['Channel', 0.83],
  Hit: ['IdleIn', 1],
  Die: ['Death', 1],
}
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
    const stormDragon = kind === 'storm-dragon'
    if (stormDragon) {
      root.name = 'Storm Dragon'
      root.scale.setScalar(0.73)
      root.position.y = 0.20
    }
    if (scout) root.scale.setScalar(0.80)
    root.traverse(node => {
      if (node instanceof THREE.SkinnedMesh) node.frustumCulled = false
    })
    const surfaces = new Map<THREE.Material, THREE.MeshStandardMaterial>()
    const unlit = new Map<THREE.MeshBasicMaterial, THREE.MeshBasicMaterial>()
    root.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return
      if (stormDragon && node.material instanceof THREE.MeshBasicMaterial) {
        const source = node.material
        if (!unlit.has(source)) unlit.set(source, source.clone())
        node.material = unlit.get(source)!
        node.castShadow = !source.transparent
        return
      }
      if (!(node.material instanceof THREE.MeshStandardMaterial)) return
      node.castShadow = true
      node.receiveShadow = true
      const source = node.material
      if (!surfaces.has(source)) surfaces.set(source, source.clone())
      node.material = surfaces.get(source)!
      if (scout && source.name === 'rust') node.material.color.setHex(0xb68e52)
    })
    const runeGem = root.getObjectByName('RuneGem') ?? null
    const mixer = new THREE.AnimationMixer(root)
    const animations = new Map(asset.animations.map(clip => [clip.name, clip]))
    const poses = stormDragon ? Object.entries(dragonPoses).map(([name, [source]]) => [name, animations.get(source)] as const)
      : [...animations]
    const clips = new Map<string, THREE.AnimationAction>()
    for (const [name, clip] of poses) {
      if (!clip) continue
      const action = mixer.clipAction(clip).play()
      action.paused = true
      action.setEffectiveWeight(0)
      clips.set(name, action)
    }
    const playerModel = kind === 'mixamo-warrior' || kind === 'novice' || kind === 'mage' || kind === 'archer'
    let equip: ((equipment: Equipment) => void) | null = null
    if (playerModel || stormDragon) {
      clips.get('Idle')?.setEffectiveWeight(1)
      mixer.update(0)
    }
    if (playerModel) equip = attachGear(root)
    const playbackSpeed = (clip: string) => stormDragon ? dragonPoses[clip]?.[1] ?? 1 : 1

    return {
      root,
      runeGem,
      equip,
      pose(pose: Pose, flash: boolean, crucibleCharge = 0) {
        const current = clips.get(pose.clip) ?? clips.get('Cast') ?? clips.get('Idle')
        for (const action of clips.values()) action.setEffectiveWeight(action === current ? 1 : 0)
        if (current) current.time = Math.min(pose.time * playbackSpeed(pose.clip), current.getClip().duration - 0.00001)
        mixer.update(0)
        unlit.forEach((surface, source) => {
          surface.color.copy(source.color)
          if (flash) surface.color.multiplyScalar(1.34)
        })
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
        const duration = (clips.get(clip)?.getClip().duration ?? 1) / playbackSpeed(clip)
        return { clip, time: time % duration }
      },
    }
  })
}
export type Character = Awaited<ReturnType<typeof loadCharacter>>
