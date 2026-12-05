import * as THREE from 'three'
import { loadCharacter, loadEnemyCharacter, type Character } from './characters'
import { createGearPreview } from './gear-view'
import type { Equipment, ItemId } from './items'
import type { ClassName } from './progression'
import type { Snapshot } from './saves'
import type { EnemyKind } from './world'
import { TargetHitboxView, type TargetHitbox } from './target-hitbox'

type PreviewModel = 'warrior' | 'mage' | 'archer' | 'storm-dragon' | EnemyKind | ItemId
type PreviewActor = Pick<Character, 'root'> & Partial<Pick<Character, 'pose' | 'equip'>>

export class CharacterPreview {
  private renderer: THREE.WebGLRenderer | null = null
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera(-1.4, 1.4, 1.4, -1.4, 0.1, 30)
  private wearer: PreviewActor | null = null
  private models = new Map<PreviewModel, Promise<PreviewActor>>()
  private model: PreviewModel | null = null
  private equipment: Equipment = {}
  private modelBounds: THREE.Sphere | null = null
  private hitbox?: () => TargetHitbox
  private hitboxView?: TargetHitboxView
  private angle = -0.25
  private unavailable = false

  constructor(private host: HTMLElement) {}

  private initialize() {
    if (this.renderer || this.unavailable) return
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      this.host.textContent = '3D preview unavailable.'
      this.unavailable = true
      return
    }
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    this.host.append(this.renderer.domElement)
    const key = new THREE.DirectionalLight(0xfff1d7, 2.45)
    key.position.set(-3, 5, 5)
    const rim = new THREE.DirectionalLight(0x9bd4ef, 1.4)
    rim.position.set(1, 3, -2.2)
    this.scene.add(key, rim, new THREE.HemisphereLight(0xe1edc9, 0x37394a, 1.55))
    const turntable = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.82, 0.11, 24),
      new THREE.MeshStandardMaterial({ color: 0x36433d, roughness: 0.95 }))
    turntable.position.y = -0.10
    this.scene.add(turntable)
    new ResizeObserver(() => this.draw()).observe(this.host)
  }

  update(className: ClassName, equipment: Equipment, appearance: Snapshot['appearance']) {
    this.equipment = { ...equipment }
    this.hitbox = undefined
    const next = appearance === 'storm-dragon' ? appearance : className === 'Mage' ? 'mage' : className === 'Archer' ? 'archer' : 'warrior'
    this.showModel(next, false, () => next === 'warrior'
      ? loadCharacter('mixamo-warrior').catch(() => loadCharacter('novice')) : loadCharacter(next))
  }

  updateEnemy(kind: EnemyKind, hitbox?: () => TargetHitbox) {
    this.equipment = {}
    this.hitbox = hitbox
    this.showModel(kind, true, () => loadEnemyCharacter(kind))
  }

  updateItem(id: ItemId) {
    this.equipment = {}
    this.hitbox = undefined
    this.showModel(id, true, async () => {
      const item = createGearPreview(id)
      item.position.y -= new THREE.Box3().setFromObject(item).min.y
      const root = new THREE.Group()
      root.add(item)
      return { root }
    })
  }

  private showModel(next: PreviewModel, fitModel: boolean, load: () => Promise<PreviewActor>) {
    this.initialize()
    if (!this.renderer) return
    if (this.model !== next) {
      this.model = next
      this.modelBounds = null
      if (this.wearer) this.scene.remove(this.wearer.root)
      this.wearer = null
      this.host.dataset.previewState = 'loading'
      let request = this.models.get(next)
      if (!request) {
        request = load()
        this.models.set(next, request)
      }
      request.then(character => {
        if (this.model !== next) return
        this.wearer = character
        if (fitModel) {
          character.pose?.({ clip: 'Idle', time: 0 }, false)
          character.root.rotation.y = 0
          this.modelBounds = new THREE.Box3().setFromObject(character.root).getBoundingSphere(new THREE.Sphere())
        }
        this.scene.add(character.root)
        delete this.host.dataset.previewState
        this.draw()
      }).catch(() => {
        if (this.model !== next) return
        this.host.dataset.previewState = 'unavailable'
      })
    }
    this.draw()
  }

  rotate(direction: number) {
    this.angle += direction * Math.PI / 4
    this.draw()
  }

  private draw() {
    const width = this.host.clientWidth
    const height = this.host.clientHeight
    if (!this.renderer || !width || !height || this.unavailable) return
    this.renderer.setSize(width, height, false)
    const dragon = this.model === 'storm-dragon'
    const bounds = this.modelBounds
    const hitbox = bounds && this.hitbox?.()
    if (hitbox) {
      if (!this.hitboxView) {
        this.hitboxView = new TargetHitboxView()
        this.scene.add(this.hitboxView)
      }
      this.hitboxView.updateDimensions(hitbox)
    }
    if (this.hitboxView) this.hitboxView.visible = !!hitbox
    const hitboxExtent = hitbox
      ? hitbox.radius + Math.max(hitbox.top - bounds.center.y, bounds.center.y - hitbox.bottom) : 0
    const horizontal = bounds ? Math.max(bounds.radius, hitboxExtent, 0.38) * 1.16 * Math.max(1, width / height)
      : Math.max(dragon ? 2.25 : 1.02, (dragon ? 1.9 : 1.45) * width / height)
    const vertical = horizontal * height / width
    Object.assign(this.camera, { left: -horizontal, right: horizontal, top: vertical, bottom: -vertical })
    this.camera.position.set(0, bounds ? bounds.center.y + 0.6 : dragon ? 2.85 : 1.65, bounds ? 9 : dragon ? 6 : 5)
    this.camera.lookAt(0, bounds ? bounds.center.y : dragon ? 0.83 : 1.13, dragon ? -0.55 : 0)
    this.camera.updateProjectionMatrix()
    if (this.wearer) {
      this.wearer.root.rotation.y = this.angle + (dragon ? 1.25 : 0)
      this.wearer.pose?.({ clip: 'Idle', time: 0 }, false)
      this.wearer.equip?.(this.equipment)
    }
    this.renderer.render(this.scene, this.camera)
  }
}
