import { dungeonXp, isSpecialization, masteryLevel, promotionLevel, levelFor, maxXp, noviceXpCap,
  specializationLevel, specializations, type ClassName, type Specialization } from './progression'
import { inDungeon, regions, type Zone } from './world'
import { canEquipItem, gearSlots, isItemId, itemDefinition, rollDungeonLoot, type Equipment, type Inventory, type Loot } from './items'

export const xpRates = [1, 2, 5, 10] as const
export type XpRate = typeof xpRates[number]
export type Snapshot = {
  version: 5
  zone: Zone
  className: ClassName
  xp: number
  fieldDefeats: string[]
  roomCleared: boolean
  dungeonClears: number
  pumpworksClears: number
  heroicClears: number
  dragonClears: number
  specialization: Specialization | null
  inventory: Inventory
  equipment: Equipment
  unclaimedLoot: Loot[]
}
export type SaveSlot = { kind: 'manual'; id: string; label: string; updated: number; snapshot: Snapshot }
type Settings = { xpRate: XpRate; showFps: boolean }
type RecordData = SaveSlot
  | { kind: 'continue'; id: 'continue'; snapshot: Snapshot }
  | ({ kind: 'settings'; id: 'settings' } & Settings)

export function readRate(value: unknown): XpRate {
  return xpRates.find(rate => rate === value) ?? 1
}

function readSettings(settings?: Partial<Settings>): Settings {
  return { xpRate: readRate(settings?.xpRate), showFps: settings?.showFps === true }
}

export function readSnapshot(value: unknown): Snapshot | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Omit<Partial<Snapshot>, 'version'> & { version?: unknown }
  if ((data.version !== 1 && data.version !== 2 && data.version !== 3 && data.version !== 4 && data.version !== 5)
    || typeof data.zone !== 'string' || !Object.hasOwn(regions, data.zone)) return null
  if (data.className !== 'Novice' && data.className !== 'Warrior' && data.className !== 'Mage' && data.className !== 'Archer') return null
  if (typeof data.xp !== 'number' || !Number.isInteger(data.xp) || data.xp < 0 || data.xp > maxXp) return null
  if ((data.className !== 'Novice' && levelFor(data.xp) < promotionLevel)
    || (data.className === 'Novice' && inDungeon(data.zone))) return null
  if (!Array.isArray(data.fieldDefeats) || typeof data.roomCleared !== 'boolean'
    || typeof data.dungeonClears !== 'number' || !Number.isSafeInteger(data.dungeonClears) || data.dungeonClears < 0) return null
  const pumpworksClears = data.version === 3 || data.version === 4 || data.version === 5 ? data.pumpworksClears : 0
  if (typeof pumpworksClears !== 'number' || !Number.isSafeInteger(pumpworksClears)
    || pumpworksClears < 0 || pumpworksClears > data.dungeonClears) return null
  const heroicClears = data.version === 4 || data.version === 5 ? data.heroicClears : 0
  const dragonClears = data.version === 5 ? data.dragonClears : 0
  const specialization = data.version === 4 || data.version === 5 ? data.specialization : null
  if (typeof heroicClears !== 'number' || !Number.isSafeInteger(heroicClears)
    || heroicClears < 0 || typeof dragonClears !== 'number' || !Number.isSafeInteger(dragonClears) || dragonClears < 0
    || heroicClears + pumpworksClears + dragonClears > data.dungeonClears) return null
  if (specialization !== null && (!isSpecialization(specialization)
    || specializations[specialization].className !== data.className || levelFor(data.xp) < specializationLevel)) return null
  if (data.zone === 'heroic' && (!specialization || !pumpworksClears)) return null
  if ((data.zone === 'emberhall' || data.zone === 'roost') && (!pumpworksClears || levelFor(data.xp) < specializationLevel)) return null
  const inventory: Inventory = {}
  const equipment: Equipment = {}
  const unclaimedLoot: Loot[] = []
  if (data.version !== 1) {
    if (!data.inventory || typeof data.inventory !== 'object' || Array.isArray(data.inventory)
      || !data.equipment || typeof data.equipment !== 'object' || Array.isArray(data.equipment)
      || !Array.isArray(data.unclaimedLoot)) return null
    for (const [id, count] of Object.entries(data.inventory)) {
      if (!isItemId(id) || !Number.isSafeInteger(count) || count <= 0) return null
      inventory[id] = count
    }
    for (const slot of gearSlots) {
      const id = data.equipment[slot]
      if (id === undefined) continue
      if (!isItemId(id) || itemDefinition(id).slot !== slot || !inventory[id] || !canEquipItem(data.className, id)) return null
      equipment[slot] = id
    }
    const clears = new Set<number>()
    for (const reward of data.unclaimedLoot) {
      if (!reward || !isItemId(reward.item) || !Number.isSafeInteger(reward.clear)
        || reward.clear <= 0 || reward.clear > data.dungeonClears || clears.has(reward.clear)) return null
      const dungeon = data.version === 2 ? 'floodgate' : reward.dungeon
      if (dungeon !== 'floodgate' && dungeon !== 'pumpworks'
        && !(dungeon === 'heroic' && (data.version === 4 || data.version === 5))
        && !(dungeon === 'embervault' && data.version === 5)) return null
      clears.add(reward.clear)
      unclaimedLoot.push({ clear: reward.clear, item: reward.item, dungeon })
    }
  } else if (data.zone === 'guardian' && data.roomCleared && data.dungeonClears > 0) {
    // A cleared legacy chamber had one unpaid reward. The same checkpoint always gets the same item.
    const seed = Math.imul(data.dungeonClears, 0x9e3779b9) >>> 0
    unclaimedLoot.push({ clear: data.dungeonClears, item: rollDungeonLoot('floodgate', seed / 0x100000000), dungeon: 'floodgate' })
  }
  const defeats = new Set(regions.field.enemies.map(enemy => enemy.id))
  const xp = data.className === 'Novice' ? Math.min(data.xp, noviceXpCap)
    : (data.version === 1 || data.version === 2) && data.dungeonClears > 0
      ? Math.max(data.xp, noviceXpCap + dungeonXp.floodgate) : data.xp
  if ((data.zone === 'intake' || data.zone === 'furnace')
    && (data.dungeonClears <= pumpworksClears + heroicClears + dragonClears || levelFor(xp) < masteryLevel)) return null
  return { version: 5, zone: data.zone, className: data.className, xp,
    fieldDefeats: [...new Set(data.fieldDefeats.filter(id => defeats.has(id)))],
    roomCleared: data.roomCleared && inDungeon(data.zone), dungeonClears: data.dungeonClears, pumpworksClears,
    heroicClears, dragonClears, specialization, inventory, equipment, unclaimedLoot }
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('floodgate', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('saves', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Another tab is blocking the save database.'))
  })
}

export async function openSaves() {
  const db = await database()

  function read<T>(request: IDBRequest<T>) {
    return new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  async function put(entry: RecordData) {
    return new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('saves', 'readwrite')
      transaction.objectStore('saves').put(entry)
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
    })
  }

  return {
    async list() {
      const records = await read(db.transaction('saves').objectStore('saves').getAll()) as RecordData[]
      return records.flatMap(entry => {
        if (entry.kind !== 'manual') return []
        const snapshot = readSnapshot(entry.snapshot)
        return snapshot ? [{ ...entry, snapshot }] : []
      }).sort((a, b) => b.updated - a.updated)
    },
    async readStartup(includeProgress = true) {
      const store = db.transaction('saves').objectStore('saves')
      const [latest, settings] = await Promise.all([
        includeProgress ? read(store.get('continue')) : undefined,
        read(store.get('settings')),
      ])
      return { snapshot: readSnapshot(latest?.snapshot), ...readSettings(settings) }
    },
    keep(snapshot: Snapshot) { return put({ kind: 'continue', id: 'continue', snapshot }) },
    updateSettings(changes: Partial<Settings>) {
      return new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('saves', 'readwrite')
        const store = transaction.objectStore('saves')
        const request = store.get('settings')
        request.onsuccess = () => {
          store.put({ kind: 'settings', id: 'settings', ...readSettings(request.result), ...changes })
        }
        transaction.oncomplete = () => resolve()
        transaction.onabort = () => reject(transaction.error)
        transaction.onerror = () => reject(transaction.error)
      })
    },
    save(label: string, snapshot: Snapshot) {
      const id = 'manual-' + Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
      return put({ kind: 'manual', id, label, snapshot, updated: Date.now() })
    },
    overwrite(expected: Pick<SaveSlot, 'id' | 'updated'>, snapshot: Snapshot) {
      return new Promise<boolean>((resolve, reject) => {
        const transaction = db.transaction('saves', 'readwrite')
        const store = transaction.objectStore('saves')
        const request = store.get(expected.id)
        let replaced = false
        request.onsuccess = () => {
          const current = request.result as RecordData | undefined
          if (current?.kind !== 'manual' || current.updated !== expected.updated) return
          store.put({ ...current, snapshot, updated: Math.max(Date.now(), current.updated + 1) })
          replaced = true
        }
        transaction.oncomplete = () => resolve(replaced)
        transaction.onabort = () => reject(transaction.error)
      })
    },
  }
}
