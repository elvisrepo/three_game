import { promotionLevel, levelFor, maxXp, type ClassName } from './progression'
import { inDungeon, regions, type Zone } from './world'

export const xpRates = [1, 2, 5, 10] as const
export type XpRate = typeof xpRates[number]
export type Snapshot = {
  version: 1
  zone: Zone
  className: ClassName
  xp: number
  fieldDefeats: string[]
  roomCleared: boolean
  dungeonClears: number
}
export type SaveSlot = { kind: 'manual'; id: string; label: string; updated: number; snapshot: Snapshot }
type RecordData = SaveSlot
  | { kind: 'continue'; id: 'continue'; snapshot: Snapshot }
  | { kind: 'settings'; id: 'settings'; xpRate: XpRate }

export function readRate(value: unknown): XpRate {
  return xpRates.find(rate => rate === value) ?? 1
}

export function readSnapshot(value: unknown): Snapshot | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Partial<Snapshot>
  if (data.version !== 1 || typeof data.zone !== 'string' || !Object.hasOwn(regions, data.zone)) return null
  if (data.className !== 'Novice' && data.className !== 'Warrior' && data.className !== 'Mage') return null
  if (typeof data.xp !== 'number' || !Number.isInteger(data.xp) || data.xp < 0 || data.xp > maxXp) return null
  if ((data.className !== 'Novice' && levelFor(data.xp) < promotionLevel)
    || (data.className === 'Novice' && inDungeon(data.zone))) return null
  if (!Array.isArray(data.fieldDefeats) || typeof data.roomCleared !== 'boolean'
    || typeof data.dungeonClears !== 'number' || !Number.isSafeInteger(data.dungeonClears) || data.dungeonClears < 0) return null
  const defeats = new Set(regions.field.enemies.map(enemy => enemy.id))
  return { version: 1, zone: data.zone, className: data.className, xp: data.xp,
    fieldDefeats: [...new Set(data.fieldDefeats.filter(id => defeats.has(id)))],
    roomCleared: data.roomCleared && inDungeon(data.zone), dungeonClears: data.dungeonClears }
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
      return records.filter((entry): entry is SaveSlot => entry.kind === 'manual' && !!readSnapshot(entry.snapshot))
        .sort((a, b) => b.updated - a.updated)
    },
    async readStartup() {
      const store = db.transaction('saves').objectStore('saves')
      const [latest, settings] = await Promise.all([read(store.get('continue')), read(store.get('settings'))])
      return { snapshot: readSnapshot(latest?.snapshot), xpRate: readRate(settings?.xpRate) }
    },
    keep(snapshot: Snapshot) { return put({ kind: 'continue', id: 'continue', snapshot }) },
    setRate(xpRate: XpRate) { return put({ kind: 'settings', id: 'settings', xpRate }) },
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
