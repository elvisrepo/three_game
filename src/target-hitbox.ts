import * as THREE from 'three'
import { isBossEnemy, type EnemyKind } from './world'

export type TargetHitbox = { radius: number; bottom: number; top: number }
export type TargetHitboxScale = Readonly<{ width: number; height: number }>

export function enemyTargetHitbox(kind: EnemyKind, attackAssist: boolean, worldPerPixel: number): TargetHitbox {
  const large = attackAssist && isBossEnemy(kind)
  return {
    radius: (large ? 0.72 : 0.5) + (attackAssist ? 7 * worldPerPixel : 0),
    bottom: 0.15,
    top: large ? 2.4 : 1.5,
  }
}

export class TargetHitboxView extends THREE.Mesh<THREE.CapsuleGeometry, THREE.MeshBasicMaterial> {
  private dimensions?: TargetHitbox

  constructor() {
    super(new THREE.CapsuleGeometry(0.5, 1.35, 4, 12), new THREE.MeshBasicMaterial({
      color: 0x81efbb, wireframe: true, transparent: true, opacity: 0.58, depthTest: false, depthWrite: false,
    }))
    this.name = 'Enemy targeting hitbox'
    this.renderOrder = 50
  }

  updateDimensions(dimensions: TargetHitbox) {
    const previous = this.dimensions
    if (previous?.radius === dimensions.radius && previous.bottom === dimensions.bottom && previous.top === dimensions.top) return
    this.dimensions = dimensions
    const { radius, bottom, top } = dimensions
    this.geometry.dispose()
    this.geometry = new THREE.CapsuleGeometry(radius, top - bottom, 4, 12)
    this.position.y = (top + bottom) / 2
  }
}
