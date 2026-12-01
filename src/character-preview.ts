import * as THREE from 'three'
import { loadCharacter, type Character } from './characters'
import type { Equipment } from './items'
import type { ClassName } from './progression'

export class CharacterPreview {
  private renderer: THREE.WebGLRenderer | null = null
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera(-1.4, 1.4, 1.4, -1.4, 0.1, 30)
  private wearer: Character | null = null
  private models = new Map<'warrior' | 'mage' | 'archer', Promise<Character>>()
  private model: 'warrior' | 'mage' | 'archer' | null = null
  private equipment: Equipment = {}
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

  update(className: ClassName, equipment: Equipment) {
    this.equipment = { ...equipment }
    this.initialize()
    if (!this.renderer) return
    const next = className === 'Mage' ? 'mage' : className === 'Archer' ? 'archer' : 'warrior'
    if (this.model !== next) {
      this.model = next
      let request = this.models.get(next)
      if (!request) {
        request = next === 'warrior' ? loadCharacter('mixamo-warrior').catch(() => loadCharacter('novice')) : loadCharacter(next)
        this.models.set(next, request)
      }
      request.then(character => {
        if (this.model !== next) return
        if (this.wearer) this.scene.remove(this.wearer.root)
        this.wearer = character
        this.scene.add(character.root)
        this.draw()
      }).catch(() => {
        if (this.model !== next) return
        this.host.textContent = 'Character model unavailable.'
        this.unavailable = true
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
    const horizontal = Math.max(1.02, 1.45 * width / height)
    const vertical = horizontal * height / width
    Object.assign(this.camera, { left: -horizontal, right: horizontal, top: vertical, bottom: -vertical })
    this.camera.position.set(0, 1.65, 5)
    this.camera.lookAt(0, 1.13, 0)
    this.camera.updateProjectionMatrix()
    if (this.wearer) {
      this.wearer.root.rotation.y = this.angle
      this.wearer.pose({ clip: 'Idle', time: 0 }, false)
      this.wearer.equip?.(this.equipment)
    }
    this.renderer.render(this.scene, this.camera)
  }
}
