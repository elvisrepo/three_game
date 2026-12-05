import { readCursorStyle, type CursorStyle } from './cursors'
import { dungeonXp, hasGuardianClear, isSpecialization, masteryLevel, firstDungeonLevel, levelFor, maxXp, firstDungeonXp,
  specializationLevel, specializations, type ClassName, type Specialization } from './progression'
import { inDungeon, regions, type Zone } from './world'
import { campaignId, canEquipItem, equipmentForInventory, gearSlots, isItemId, itemDefinition, lootClaimKey, rollDungeonLoot,
  type Equipment, type Inventory, type ItemId, type Loot } from './items'

export const xpRates = [1, 2, 5, 10] as const
export type XpRate = typeof xpRates[number]
export type Snapshot = {
  version: 5
  characterId?: string
  appearance?: 'storm-dragon'
  zone: Zone
  className: ClassName
  xp: number
  fieldDefeats: string[]
  roomCleared: boolean
  dungeonClears: number
  pumpworksClears: number
  heroicClears: number
  dragonClears: number
  crucibleClears: number
  specialization: Specialization | null
  inventory: Inventory
  equipment: Equipment
  unclaimedLoot: Loot[]
}
export type SaveSlot = { kind: 'manual'; id: string; label: string; updated: number; snapshot: Snapshot }
type CharacterSave = { kind: 'character'; id: string; label: string; snapshot: Snapshot; claimed: Set<string> }
type Vault = { kind: 'vault'; id: 'vault'; inventory: Inventory }
export type VaultMove = { item: ItemId; direction: 'deposit' | 'withdraw' }
export type CastMode = 'quick' | 'normal'
type Settings = { xpRate: XpRate; showFps: boolean; castMode: CastMode; cursorStyle: CursorStyle }
type RecordData = SaveSlot
  | CharacterSave | Vault
  | { kind: 'continue'; id: 'continue'; snapshot: Snapshot }
  | ({ kind: 'settings'; id: 'settings' } & Settings)

export function readRate(value: unknown): XpRate {
  return xpRates.find(rate => rate === value) ?? 1
}

export function readCastMode(value: unknown): CastMode {
  return value === 'normal' ? 'normal' : 'quick'
}

function readSettings(settings?: Partial<Settings>): Settings {
  return {
    xpRate: readRate(settings?.xpRate),
    showFps: settings?.showFps === true,
    castMode: readCastMode(settings?.castMode),
    cursorStyle: readCursorStyle(settings?.cursorStyle),
  }
}

export function readSnapshot(value: unknown): Snapshot | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Omit<Partial<Snapshot>, 'version' | 'className'> & { version?: unknown; className?: ClassName | 'Novice' }
  if ((data.version !== 1 && data.version !== 2 && data.version !== 3 && data.version !== 4 && data.version !== 5)
    || typeof data.zone !== 'string' || !Object.hasOwn(regions, data.zone)) return null
  if (data.characterId !== undefined && !isCampaignId(data.characterId)) return null
  if (data.appearance !== undefined && data.appearance !== 'storm-dragon') return null
  if (data.className !== 'Novice' && data.className !== 'Warrior' && data.className !== 'Mage' && data.className !== 'Archer') return null
  if (typeof data.xp !== 'number' || !Number.isInteger(data.xp) || data.xp < 0 || data.xp > maxXp) return null
  const className = data.className === 'Novice' ? 'Warrior' : data.className
  if (inDungeon(data.zone) && (data.className === 'Novice' || levelFor(data.xp) < firstDungeonLevel)) return null
  if (!Array.isArray(data.fieldDefeats) || typeof data.roomCleared !== 'boolean'
    || typeof data.dungeonClears !== 'number' || !Number.isSafeInteger(data.dungeonClears) || data.dungeonClears < 0) return null
  const pumpworksClears = data.version === 3 || data.version === 4 || data.version === 5 ? data.pumpworksClears : 0
  if (typeof pumpworksClears !== 'number' || !Number.isSafeInteger(pumpworksClears)
    || pumpworksClears < 0 || pumpworksClears > data.dungeonClears) return null
  const heroicClears = data.version === 4 || data.version === 5 ? data.heroicClears : 0
  const dragonClears = data.version === 5 ? data.dragonClears : 0
  const crucibleClears = data.version === 5 && data.crucibleClears !== undefined ? data.crucibleClears : 0
  const specialization = data.version === 4 || data.version === 5 ? data.specialization : null
  if (typeof heroicClears !== 'number' || !Number.isSafeInteger(heroicClears)
    || heroicClears < 0 || typeof dragonClears !== 'number' || !Number.isSafeInteger(dragonClears) || dragonClears < 0
    || !Number.isSafeInteger(crucibleClears) || crucibleClears < 0
    || heroicClears + pumpworksClears + dragonClears + crucibleClears > data.dungeonClears) return null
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
      if (!isItemId(id) || itemDefinition(id).slot !== slot || !inventory[id] || !canEquipItem(className, id)) return null
      equipment[slot] = id
    }
    const clears = new Set<number>()
    const rewardIds = new Set<string>()
    for (const reward of data.unclaimedLoot) {
      if (!reward || !isItemId(reward.item) || !Number.isSafeInteger(reward.clear)
        || reward.clear <= 0 || reward.clear > data.dungeonClears || clears.has(reward.clear)) return null
      if (reward.id !== undefined) {
        if (!isCampaignId(reward.id) || rewardIds.has(reward.id)) return null
        rewardIds.add(reward.id)
      }
      const dungeon = data.version === 2 ? 'floodgate' : reward.dungeon
      if (dungeon !== 'floodgate' && dungeon !== 'pumpworks'
        && !(dungeon === 'heroic' && (data.version === 4 || data.version === 5))
        && !((dungeon === 'embervault' || dungeon === 'crucible') && data.version === 5)) return null
      clears.add(reward.clear)
      unclaimedLoot.push({ clear: reward.clear, item: reward.item, dungeon, ...(reward.id ? { id: reward.id } : {}) })
    }
  } else if (data.zone === 'guardian' && data.roomCleared && data.dungeonClears > 0) {
    // A cleared legacy chamber had one unpaid reward. The same checkpoint always gets the same item.
    const seed = Math.imul(data.dungeonClears, 0x9e3779b9) >>> 0
    unclaimedLoot.push({ clear: data.dungeonClears, item: rollDungeonLoot('floodgate', seed / 0x100000000), dungeon: 'floodgate' })
  }
  const defeats = new Set(regions.field.enemies.map(enemy => enemy.id))
  const xp = data.className === 'Novice' ? Math.min(data.xp, firstDungeonXp)
    : (data.version === 1 || data.version === 2) && data.dungeonClears > 0
      ? Math.max(data.xp, firstDungeonXp + dungeonXp.floodgate) : data.xp
  if ((data.zone === 'intake' || data.zone === 'furnace')
    && (data.dungeonClears <= pumpworksClears + heroicClears + dragonClears || levelFor(xp) < masteryLevel)) return null
  const progress = { dungeonClears: data.dungeonClears, pumpworksClears, heroicClears, dragonClears, crucibleClears }
  const zone = data.zone === 'field' ? 'field'
    : data.zone === 'crucible' && hasGuardianClear(progress) ? 'crucible' : 'city'
  if (zone === 'crucible' && data.roomCleared && data.crucibleClears === undefined
    && progress.dungeonClears < Number.MAX_SAFE_INTEGER) {
    // A checkpoint recorded before Veyr dropped gear can still claim one reward.
    const clear = ++progress.dungeonClears
    const seed = Math.imul(clear, 0x9e3779b9) >>> 0
    unclaimedLoot.push({ clear, item: rollDungeonLoot('crucible', seed / 0x100000000, className), dungeon: 'crucible' })
    progress.crucibleClears = 1
  }
  return { version: 5, ...(data.characterId ? { characterId: data.characterId } : {}),
    ...(data.appearance ? { appearance: data.appearance } : {}), zone, className, xp,
    fieldDefeats: [...new Set(data.fieldDefeats.filter(id => defeats.has(id)))],
    roomCleared: zone === 'crucible' && data.roomCleared, ...progress, specialization, inventory, equipment, unclaimedLoot }
}

function isCampaignId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}

function withCharacterGear(snapshot: Snapshot, inventory: Inventory, claimed: ReadonlySet<string>): Snapshot {
  return { ...snapshot, inventory, equipment: equipmentForInventory(snapshot.equipment, inventory),
    unclaimedLoot: snapshot.unclaimedLoot.filter(reward => !claimed.has(lootClaimKey(reward))) }
}

function removeCopy(inventory: Inventory, item: ItemId) {
  const count = inventory[item] ?? 0
  if (count > 1) inventory[item] = count - 1
  else delete inventory[item]
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('floodgate', 2)
    request.onupgradeneeded = event => {
      if (event.oldVersion === 0) {
        request.result.createObjectStore('saves', { keyPath: 'id' })
        return
      }
      const store = request.transaction!.objectStore('saves')
      const records = store.getAll()
      records.onsuccess = () => {
        const groups = new Map<ClassName | 'Novice', { entry: SaveSlot | Extract<RecordData, { kind: 'continue' }>; snapshot: Snapshot }[]>()
        for (const entry of records.result as RecordData[]) {
          if (entry.kind !== 'continue' && entry.kind !== 'manual') continue
          const snapshot = readSnapshot(entry.snapshot)
          if (!snapshot || snapshot.characterId) continue
          const originalClass = entry.snapshot.className
          const group = groups.get(originalClass) ?? []
          group.push({ entry, snapshot })
          groups.set(originalClass, group)
        }
        for (const group of groups.values()) {
          // Legacy saves identify the class. Continue is the latest active save for that class.
          const priority = (record: typeof group[number]) => record.entry.kind === 'continue' ? Infinity : record.entry.updated
          const latest = group.reduce((best, record) => priority(record) > priority(best) ? record : best)
          const characterId = campaignId()
          const pending = new Set(latest.snapshot.unclaimedLoot.map(lootClaimKey))
          const claimed = new Set<string>()
          for (const { entry, snapshot } of group) {
            for (const reward of snapshot.unclaimedLoot) {
              const key = lootClaimKey(reward)
              if (reward.clear <= latest.snapshot.dungeonClears && !pending.has(key) && latest.snapshot.inventory[reward.item]) {
                claimed.add(key)
              }
            }
            store.put({ ...entry, snapshot: { ...snapshot, characterId } })
          }
          store.put({ kind: 'character', id: 'character-' + characterId,
            label: latest.entry.kind === 'manual' ? latest.entry.label : 'Adventurer',
            snapshot: { ...latest.snapshot, characterId }, claimed } satisfies CharacterSave)
        }
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Another tab is blocking the save database.'))
  })
}

export async function openSaves() {
  const db = await database()
  db.onversionchange = () => db.close()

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

  async function keep(snapshot: Snapshot, claims: readonly Loot[] = [], move?: VaultMove, label?: string) {
    const characterId = snapshot.characterId ?? campaignId()
    const key = 'character-' + characterId
    const transaction = db.transaction('saves', 'readwrite')
    const store = transaction.objectStore('saves')
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    void done.catch(() => {})
    try {
      const [previous, vault] = await Promise.all([
        read(store.get(key)) as Promise<CharacterSave | undefined>,
        move ? read(store.get('vault')) as Promise<Vault | undefined> : undefined,
      ])
      const inventory = { ...(previous?.snapshot.inventory ?? snapshot.inventory) }
      const claimed = new Set(previous?.claimed)
      for (const reward of claims) {
        const id = lootClaimKey(reward)
        if (claimed.has(id)) continue
        // A first checkpoint already includes any rewards collected before it was written.
        if (previous) inventory[reward.item] = (inventory[reward.item] ?? 0) + 1
        claimed.add(id)
      }
      const shared = { ...vault?.inventory }
      let moved = false
      if (move && snapshot.zone === 'city') {
        const { item, direction } = move
        const depositing = direction === 'deposit'
        const source = depositing ? inventory : shared
        const destination = depositing ? shared : inventory
        const equipped = depositing && snapshot.equipment[itemDefinition(item).slot] === item ? 1 : 0
        if ((source[item] ?? 0) > equipped && (destination[item] ?? 0) < Number.MAX_SAFE_INTEGER) {
          removeCopy(source, item)
          destination[item] = (destination[item] ?? 0) + 1
          store.put({ kind: 'vault', id: 'vault', inventory: shared } satisfies Vault)
          moved = true
        }
      }
      const latest = withCharacterGear({
        ...snapshot, characterId, appearance: previous ? previous.snapshot.appearance : snapshot.appearance,
      }, inventory, claimed)
      const character: CharacterSave = { kind: 'character', id: key, label: previous?.label ?? label ?? 'Adventurer',
        snapshot: latest, claimed }
      store.put(character)
      store.put({ kind: 'continue', id: 'continue', snapshot: latest } satisfies RecordData)
      await done
      return { character, vault: shared, moved }
    } catch (error) {
      try { transaction.abort() } catch { /* The transaction may have already aborted. */ }
      throw error
    }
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
    async listCharacters() {
      const records = await read(db.transaction('saves').objectStore('saves').getAll()) as RecordData[]
      return records.flatMap(entry => {
        if (entry.kind !== 'character') return []
        const snapshot = readSnapshot(entry.snapshot)
        return snapshot ? [{ ...entry, snapshot }] : []
      })
    },
    async readVault() {
      const vault = await read(db.transaction('saves').objectStore('saves').get('vault')) as Vault | undefined
      return vault?.inventory ?? {}
    },
    async exportCheckpoint(snapshot: Snapshot) {
      const character = await read(db.transaction('saves').objectStore('saves').get('character-' + snapshot.characterId)) as CharacterSave | undefined
      return character ? withCharacterGear(snapshot, character.snapshot.inventory, character.claimed) : snapshot
    },
    async readStartup(includeProgress = true) {
      const store = db.transaction('saves').objectStore('saves')
      const [latest, settings] = await Promise.all([
        includeProgress ? read(store.get('continue')) : undefined,
        read(store.get('settings')),
      ])
      return { snapshot: readSnapshot(latest?.snapshot), ...readSettings(settings) }
    },
    keep,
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
      return put({ kind: 'manual', id: 'manual-' + campaignId(), label,
        snapshot: { ...snapshot, characterId: snapshot.characterId ?? campaignId() }, updated: Date.now() })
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
