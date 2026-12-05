import * as THREE from 'three'
import { abilities } from './abilities'
import type { Game } from './game'

const disc = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2)
const ring = new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2)
const strip = new THREE.PlaneGeometry(2, 1).rotateX(-Math.PI / 2)

function marker(geometry: THREE.BufferGeometry) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
  }))
  mesh.visible = false
  return mesh
}

export class LabEnemySpellView {
  readonly group = new THREE.Group()
  private markers: ReturnType<typeof this.makeMarkers>[] = []

  private makeMarkers() {
    const area = marker(disc), edge = marker(ring), inner = marker(ring), line = marker(strip), aura = marker(ring)
    for (const mesh of [area, edge, inner, line, aura]) this.group.add(mesh)
    return { area, edge, inner, line, aura }
  }

  update(enemies: Game['enemies']) {
    enemies.forEach((enemy, index) => {
      const spells = enemy.labSpells
      if (!this.markers[index] && !spells) return
      const { area, edge, inner, line, aura } = this.markers[index] ??= this.makeMarkers()
      const effect = enemy.hp ? spells?.warning ?? spells?.impact : undefined
      area.visible = edge.visible = !!effect && !effect.line
      inner.visible = !!effect?.innerRadius && !effect.line
      line.visible = !!effect?.line
      const buff = enemy.hp ? spells?.buff : undefined
      aura.visible = !!buff
      if (buff) {
        aura.position.set(enemy.position.x, 0.11, enemy.position.z)
        aura.scale.set(0.86, 1, 0.86)
        aura.material.color.setHex(abilities[buff.id].color)
        aura.material.opacity = Math.min(0.9, buff.remaining * 2)
      }
      if (!effect) return
      const color = abilities[effect.id].color
      const progress = 1 - Math.max(0, effect.remaining / effect.duration)
      const active = effect === spells?.impact
      const { from, end, radius, innerRadius } = effect
      if (effect.line) {
        const dx = end.x - from.x, dz = end.z - from.z
        line.position.set((from.x + end.x) * 0.5, 0.09, (from.z + end.z) * 0.5)
        line.scale.set(radius, 1, Math.hypot(dx, dz))
        line.rotation.y = Math.atan2(dx, dz)
        line.material.color.setHex(color)
        line.material.opacity = active ? 0.8 * (1 - progress) : 0.23 + 0.28 * progress
      } else {
        area.position.set(end.x, 0.086, end.z)
        edge.position.set(end.x, 0.092, end.z)
        inner.position.set(end.x, 0.094, end.z)
        area.scale.set(radius, 1, radius)
        edge.scale.set(radius, 1, radius)
        inner.scale.set(innerRadius, 1, innerRadius)
        area.material.color.setHex(color)
        edge.material.color.setHex(color)
        inner.material.color.setHex(color)
        area.material.opacity = innerRadius ? 0 : active ? 0.58 * (1 - progress) : 0.12 + 0.18 * progress
        inner.material.opacity = edge.material.opacity = active ? 0.95 * (1 - progress) : 0.7 + 0.2 * progress
      }
    })
    for (const markers of this.markers.slice(enemies.length)) {
      if (markers) for (const mesh of Object.values(markers)) mesh.visible = false
    }
  }
}
