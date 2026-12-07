import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-architecture-tests',
  appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null },
})
after(() => vite.close())

const { dodgeRules, Game, manaRules } = await vite.ssrLoadModule('/src/game.ts')
const { abilities, abilityIds } = await vite.ssrLoadModule('/src/abilities.ts')
const { gen2BankFor, gen2SpellIds, gen2Vol2SpellIds } = await vite.ssrLoadModule('/src/gen2-spells.ts')
const { readSnapshot } = await vite.ssrLoadModule('/src/saves.ts')
const { possibleDungeonDrops, rollDungeonLoot } = await vite.ssrLoadModule('/src/items.ts')
const { kits, maxXp, firstDungeonXp } = await vite.ssrLoadModule('/src/progression.ts')
const { fieldCamps, regions } = await vite.ssrLoadModule('/src/world.ts')

function restore(overrides, game = new Game()) {
  const snapshot = readSnapshot({ ...game.snapshot(), ...overrides })
  assert.ok(snapshot, 'Fixture must pass the real checkpoint validator')
  game.restore(snapshot)
  if (overrides.zone === 'yard') game.enter('yard')
  return game
}

test('G6: customized Lab groups spawn atomically and keep their builds on restart', () => {
  const lab = new Game(true)
  const [guard] = regions.yard.enemies
  const build = { hp: 240, armor: 13, damagePercent: 50, nativeAttacks: false, spells: ['frostLance', 'inkKraken'] }
  assert.ok(lab.addLabEnemy(guard, 5, build))
  assert.equal(lab.labRoster.length, 4)
  lab.setDefaultLabEnemies(false)
  assert.ok(lab.addLabEnemy(regions.crucible.enemies[0], 2, build))
  assert.equal(lab.labRoster.length, 0)
  assert.equal(lab.addLabEnemy(guard, 3, build), null)
  build.spells.length = 0
  lab.returnToSpawn()
  assert.equal(new Set(lab.enemies.map(enemy => JSON.stringify(enemy.position))).size, 3)
  assert.ok(lab.enemies.every(enemy => enemy.hp === 240 && enemy.build.spells.length === 2))
  lab.hurtEnemy(lab.enemies[0], 30)
  assert.equal(lab.enemies[0].hp, 223)
  lab.returnToSpawn()
  assert.ok(lab.enemies.every(enemy => enemy.hp === 240 && !enemy.labSpells.warning))
})

test('G6: enemies can cast every Spell Lab spell with a warning and a hostile effect', () => {
  const [guard] = regions.yard.enemies
  for (const id of abilityIds) {
    const lab = new Game(true)
    lab.setDefaultLabEnemies(false)
    assert.equal(lab.addLabEnemy(guard, 1, { hp: 100, armor: 0, damagePercent: 50, nativeAttacks: false, spells: [id] }), null)
    lab.returnToSpawn()
    const [enemy] = lab.enemies
    lab.player.position = { x: 0, z: 0 }
    const startHp = lab.player.hp
    lab.step(1 / 60)
    assert.equal(enemy.labSpells.warning?.id, id)
    assert.equal(lab.player.hp, startHp)
    if (id === 'glacialCrown') lab.player.position.x += 2.2
    for (let i = 0; i < 101; i++) lab.step(1 / 60)
    if (abilities[id].shape === 'drawn-path') {
      assert.equal(lab.player.hp, startHp, id + ' waits for impact')
      const [cast] = lab.drawnSpellCasts
      assert.equal(cast?.id, id)
      assert.equal(cast.casterId, enemy.id)
      assert.deepEqual(cast.path, [cast.origin, cast.end])
      assert.equal(enemy.labSpells.impact, null)
      lab.impactDrawnSpell(cast)
      assert.equal(startHp - lab.player.hp, abilities[id].damage / 2)
      const afterImpact = lab.player.hp
      lab.impactDrawnSpell(cast)
      assert.equal(lab.player.hp, afterImpact)
    }
    if (abilities[id].aim === 'self') assert.equal(enemy.labSpells.buff?.id, id)
    else assert.ok(lab.player.hp < startHp, id + ' hits a player who stays in its danger area')
    if (id === 'firePortal' || id === 'verdantGate') {
      assert.equal(enemy.labSpells.impact, null)
      const [cast] = enemy.labSpells.book.casts
      assert.equal(cast?.id, id)
      assert.equal(cast.casterId, enemy.id)
      assert.equal(startHp - lab.player.hp, 12)
      lab.finishLabSpell(cast)
      assert.equal(enemy.labSpells.book.casts.length, 0)
    }
    if (id === 'frostLance') assert.equal(startHp - lab.player.hp, 14)
    assert.equal(enemy.strike, null)
    assert.equal(lab.abilityBook.casts.length, 0)
  }
})

test('G6: player and hostile Gen 2 casts run independently and reset together', () => {
  const lab = new Game(true)
  lab.setDefaultLabEnemies(false)
  assert.equal(lab.addLabEnemy(regions.yard.enemies[0], 2, {
    hp: 100, armor: 0, damagePercent: 50, nativeAttacks: false, spells: ['prismCathedral', 'paperDragon'],
  }), null)
  lab.returnToSpawn()
  lab.player.position = { x: 0, z: 0 }
  lab.enemies[1].position = { x: 1, z: -4.5 }
  lab.step(1 / 60)
  assert.ok(lab.enemies.every(enemy => enemy.labSpells.warning?.id === 'prismCathedral'))
  const hp = lab.player.hp
  assert.ok(lab.useAbility('paperDragon', { x: 0, z: -4.5 }))
  assert.ok(lab.useAbility('prismCathedral', { x: 0, z: -4.5 }))
  for (let i = 0; i < 60; i++) lab.step(1 / 60)
  assert.equal(lab.player.hp, hp - 24)
  assert.deepEqual(lab.labGen2Casts.map(cast => cast.casterId), lab.enemies.map(enemy => enemy.id))
  assert.ok(lab.labGen2Casts.every(cast => cast.id === 'prismCathedral'))
  assert.deepEqual(lab.abilityBook.casts.map(cast => cast.id), ['paperDragon', 'prismCathedral'])
  assert.ok(lab.useAbility('frostLance', { x: 0, z: -4.5 }))
  const [first, second] = lab.labGen2Casts
  lab.finishLabGen2(first)
  assert.deepEqual(lab.labGen2Casts, [second])
  assert.equal(lab.abilityBook.casts.length, 3)
  lab.returnToSpawn()
  assert.deepEqual(lab.labGen2Casts, [])
  assert.deepEqual(lab.abilityBook.casts, [])
  assert.ok(lab.enemies.every(enemy => !enemy.labSpells.warning))
})

test('G3: Stone Guardian drop odds match the weighted roll for each class', () => {
  for (const className of ['Warrior', 'Mage', 'Archer']) {
    const drops = possibleDungeonDrops('floodgate', className)
    const rolled = new Map()
    for (let roll = 0; roll < 100; roll++) {
      const item = rollDungeonLoot('floodgate', (roll + 0.5) / 100, className)
      rolled.set(item, (rolled.get(item) ?? 0) + 1)
    }
    assert.deepEqual(drops, Array.from(rolled, ([item, weight]) => ({ item, chance: weight / 100 })))
    assert.equal(drops.length, className === 'Archer' ? 5 : 6)
    if (className === 'Archer') assert.deepEqual(drops[0], { item: 'sluice-longbow', chance: 0.4 })
  }
})

test('G6: Lab enemy setups repeat and temporary items respect class equipment rules', () => {
  const campaign = new Game()
  const campaignSnapshot = campaign.snapshot()
  const { enemies } = regions.crucible
  const [veyr, sentry] = enemies
  assert.ok(campaign.addLabEnemy(veyr))
  campaign.equipLabItem('cinder-prism')
  campaign.setDefaultLabEnemies(false)
  assert.deepEqual(campaign.snapshot(), campaignSnapshot)

  const lab = new Game(true)
  const startingGear = { weapon: 'runecarved-focus' }
  lab.configureLabCharacter({ ...campaignSnapshot, className: 'Mage', equipment: startingGear })
  lab.setDefaultLabEnemies(false)
  assert.equal(lab.addLabEnemy(veyr), null)
  assert.ok(lab.addLabEnemy(veyr), 'The yard supports one boss at a time')
  for (let index = 0; index < 7; index++) assert.equal(lab.addLabEnemy(sentry), null)
  assert.ok(lab.addLabEnemy(sentry), 'The selected lineup has a spawn limit')
  lab.returnToSpawn()
  assert.equal(lab.usesCampaignSaves, false)
  assert.equal(lab.encounterSize, 8)
  const lineup = lab.enemies.map(({ id, position }) => ({ id, position }))
  assert.equal(new Set(lineup.map(enemy => enemy.id)).size, 8)
  assert.ok(lab.enemies.every(enemy => enemy.xp === 0))
  lab.hurtEnemy(lab.enemies[0], 10)
  lab.equipLabItem('sluice-longbow')
  assert.equal(lab.equipment.weapon, 'runecarved-focus')
  lab.equipLabItem('emberglass-focus')
  lab.equipLabItem('floodgate-sigil')
  lab.returnToSpawn()
  assert.deepEqual(lab.enemies.map(({ id, position }) => ({ id, position })), lineup)
  assert.equal(lab.enemies[0].hp, veyr.maxHp)
  assert.equal(lab.equipment.weapon, 'emberglass-focus')
  assert.equal(lab.canUseTrinket, true)
  assert.deepEqual(lab.inventory, {})
  assert.deepEqual(startingGear, { weapon: 'runecarved-focus' })
  lab.restoreLabGear()
  assert.deepEqual(lab.equipment, startingGear)
  lab.setDefaultLabEnemies(true)
  lab.returnToSpawn()
  assert.equal(lab.encounterSize, 4)
})

test('G15: Storm Dragon is an optional appearance across campaign saves and Lab builds', () => {
  const ordinary = new Game()
  assert.equal(readSnapshot(ordinary.snapshot()).appearance, undefined)
  assert.equal(readSnapshot({ ...ordinary.snapshot(), appearance: 'unrecognized' }), null)
  const dragon = restore({ appearance: 'storm-dragon', className: 'Mage', xp: firstDungeonXp })
  const snapshot = readSnapshot(JSON.parse(JSON.stringify(dragon.snapshot())))
  assert.equal(snapshot.appearance, 'storm-dragon')
  assert.equal(snapshot.className, 'Mage')
  const lab = new Game(true)
  lab.configureLabCharacter(snapshot)
  assert.equal(lab.appearance, 'storm-dragon')
  lab.configureLabCharacter('Warrior')
  assert.equal(lab.appearance, undefined)
})

test('G1: the city portal stays accessible and retired dungeon checkpoints resume in the city', () => {
  const game = new Game()
  assert.deepEqual(game.landmarks.map(site => site.id), ['field', 'portal'])
  game.approach('portal')
  assert.equal(game.portalOpen, true)
  game.closePortal()
  assert.equal(game.portalOpen, false)
  for (const zone of ['sluice', 'cistern', 'guardian', 'intake', 'furnace', 'heroic', 'emberhall', 'roost']) {
    const reward = { clear: 1, item: 'guardian-plate', dungeon: 'floodgate' }
    const resumed = restore({ zone, xp: maxXp, dungeonClears: 2, pumpworksClears: 1,
      specialization: 'Vanguard', roomCleared: true, unclaimedLoot: [reward] })
    assert.equal(resumed.zone, 'city')
    assert.equal(resumed.xp, maxXp)
    assert.deepEqual(resumed.unclaimedLoot, [reward])
  }
})

test('G1: defeating the Guardian unlocks the Crucible for the same campaign character', () => {
  const game = restore({ appearance: 'storm-dragon', className: 'Mage', xp: maxXp,
    dungeonClears: 2, pumpworksClears: 1, dragonClears: 1 })
  const characterId = game.characterId
  game.openPortal()
  assert.equal(game.crucibleUnlocked, false)
  assert.equal(game.enterCrucible(), false)
  assert.equal(readSnapshot({ ...game.snapshot(), zone: 'crucible' }).zone, 'city')
  game.closePortal()
  game.enter('field')
  for (const enemy of game.enemies) game.hurtEnemy(enemy, enemy.hp)
  const guardian = game.enemies.at(-1)
  game.hurtEnemy(guardian, guardian.hp)
  game.enter('city')
  assert.equal(game.enterCrucible(), false, 'Travel requires an open portal')
  game.openPortal()
  assert.equal(game.enterCrucible(), true)
  assert.equal(game.usesCampaignSaves, true)
  assert.equal(game.zone, 'crucible')
  assert.equal(game.characterId, characterId)
  assert.equal(game.appearance, 'storm-dragon')
  assert.equal(game.xp, maxXp)
  assert.equal(game.unclaimedLoot.length, 1, 'The Guardian reward follows the player')

  const checkpoint = readSnapshot(game.snapshot())
  const resumed = new Game()
  resumed.restore(checkpoint)
  assert.equal(resumed.zone, 'crucible')
  assert.equal(resumed.enemies.filter(enemy => enemy.hp).length, 6)
  assert.equal(resumed.crucibleGateClosed, true)
  resumed.approach('return-portal')
  assert.equal(resumed.zone, 'crucible')
  assert.equal(resumed.landmarks.some(site => site.id === 'return-portal'), false)

  for (const sentry of resumed.enemies.filter(enemy => enemy.kind === 'demon')) resumed.hurtEnemy(sentry, sentry.hp)
  const veyr = resumed.enemies.find(enemy => enemy.kind === 'veyr')
  resumed.hurtEnemy(veyr, veyr.hp)
  resumed.hurtEnemy(veyr, 1)
  assert.equal(resumed.crucibleClears, 1)
  const reward = resumed.lootAtChest
  assert.equal(reward.dungeon, 'crucible')
  assert.equal(resumed.unclaimedLoot.filter(drop => drop.dungeon === 'crucible').length, 1)
  resumed.restore(readSnapshot(resumed.snapshot()))
  assert.equal(resumed.phase, 'cleared')
  assert.match(resumed.crucibleObjective, /Veyr defeated/)
  assert.deepEqual(resumed.lootAtChest, reward)
  assert.equal(resumed.landmarks.some(site => site.id === 'return-portal'), true)
  assert.equal(resumed.claimLoot(reward.clear), true)
  assert.equal(resumed.claimLoot(reward.clear), false)
  resumed.approach('return-portal')
  assert.equal(resumed.zone, 'city')
  assert.equal(resumed.inventory[reward.item], 1)
})

test('G3: an older cleared Crucible checkpoint gets a stable one-time reward', () => {
  const { crucibleClears, ...snapshot } = new Game().snapshot()
  const old = { ...snapshot, className: 'Archer', zone: 'crucible', xp: 780, roomCleared: true, dungeonClears: 1 }
  const migrated = readSnapshot(old)
  assert.equal(migrated.crucibleClears, 1)
  assert.equal(migrated.dungeonClears, 2)
  assert.equal(migrated.unclaimedLoot.length, 1)
  assert.equal(migrated.unclaimedLoot[0].dungeon, 'crucible')
  assert.deepEqual(readSnapshot(old), migrated)
  assert.deepEqual(readSnapshot(migrated), migrated)
  const game = new Game()
  game.restore(migrated)
  assert.equal(game.claimLoot(migrated.unclaimedLoot[0].clear), true)
  assert.deepEqual(readSnapshot(game.snapshot()).unclaimedLoot, [])
})

test('G2: all classes start at level 1 and can awaken the Stone Guardian in Briarfields', () => {
  for (const className of ['Warrior', 'Mage', 'Archer']) {
    const game = restore({ className, xp: 0 })
    assert.equal(game.level, 1)
    assert.equal(game.kit, kits[className])
    assert.equal(game.player.hp, kits[className].maxHp)
    assert.equal(game.masterySkill, null)
    assert.equal(game.landmarks.some(site => site.id === 'trainer'), false)
    game.openSpecialization()
    assert.equal(game.specializationOpen, false)

    game.enter('field')
    game.step(1 / 60)
    assert.equal(game.enemies.some(enemy => enemy.active), false, 'The player can read the first objective at spawn')
    for (const [index, camp] of fieldCamps.entries()) {
      assert.match(game.fieldObjective, new RegExp('^' + (index + 1) + ' / 3'))
      for (const { id } of camp.enemies) {
        const enemy = game.enemies.find(unit => unit.id === id)
        for (let frame = 0; frame < 900 && enemy.hp && game.player.hp; frame++) {
          if (!game.target) game.select(enemy)
          if (index === 2 && frame % 6 === 0 && game.reachableEnemy(enemy, game.kit.attackRange)) {
            game.castCleave(enemy.position, enemy)
            game.castBurst(enemy.position)
          }
          game.step(1 / 60)
        }
        assert.equal(enemy.hp, 0, className + ' can defeat ' + id)
        assert.ok(game.player.hp, className + ' survives ' + id)
      }
    }
    assert.equal(game.phase, 'fighting')
    assert.equal(game.xp, firstDungeonXp)
    assert.equal(game.defeats, 8)
    assert.equal(game.encounterSize, 9)
    assert.equal(game.enemies.at(-1).kind, 'guardian')
    assert.match(game.fieldObjective, /Stone Guardian/)
    game.restore(readSnapshot(game.snapshot()))
    assert.equal(game.enemies.length, 8)
    assert.equal(game.defeats, 0)
    assert.match(game.fieldObjective, /East camp/)
  }
})

test('G2: Briarfields camps repopulate and only the Guardian awards XP on a replay', () => {
  const fieldDefeats = fieldCamps.flatMap(camp => camp.enemies.map(enemy => enemy.id))
  const game = restore({ appearance: 'storm-dragon', className: 'Mage', xp: firstDungeonXp, fieldDefeats })
  game.approach('field')
  for (let frame = 0; frame < 360 && game.zone === 'city'; frame++) game.step(1 / 60)
  assert.equal(game.zone, 'field')
  assert.equal(game.phase, 'fighting')
  assert.equal(game.enemies.filter(enemy => enemy.hp).length, fieldDefeats.length)
  assert.equal(game.defeats, 0)
  game.player.hp -= 20
  game.hurtEnemy(game.enemies[0], game.enemies[0].hp)
  assert.equal(game.player.hp, game.player.maxHp - 20)
  assert.equal(game.defeats, 1)
  for (const enemy of game.enemies.slice(1)) game.hurtEnemy(enemy, enemy.hp)
  assert.equal(game.phase, 'fighting')
  assert.equal(game.defeats, fieldDefeats.length)
  assert.equal(game.xp, firstDungeonXp)
  assert.deepEqual(game.snapshot().fieldDefeats, fieldDefeats)
  const boss = game.enemies.at(-1)
  game.hurtEnemy(boss, boss.hp)
  assert.equal(game.defeats, 9)
  assert.equal(game.level, 12)
  assert.match(game.fieldObjective, /Collect your reward/)
  game.returnToSpawn()
  assert.equal(game.defeats, 0)
  assert.equal(game.phase, 'fighting')
})

test('G2: old Novice checkpoints retain progress and gear as Warriors', () => {
  const legacy = { ...new Game().snapshot(), className: 'Novice', xp: 170, fieldDefeats: ['scout-a'],
    inventory: { 'sluice-reaver': 1 }, equipment: { weapon: 'sluice-reaver' } }
  const migrated = readSnapshot(legacy)
  assert.deepEqual(migrated, { ...legacy, className: 'Warrior' })
  assert.deepEqual(readSnapshot(migrated), migrated)
  const game = new Game()
  game.restore(migrated)
  assert.equal(game.level, 5)
  assert.equal(game.kit, kits.Warrior)
})

test('G2: level 15 specialization is selected through the city menu and respects the class', () => {
  const game = restore({ className: 'Mage', xp: maxXp, zone: 'field' })
  game.openSpecialization()
  assert.equal(game.specializationOpen, false)
  game.enter('city')
  game.specialize('Pyromancer')
  assert.equal(game.specialization, null)
  game.openSpecialization()
  game.specialize('Vanguard')
  assert.equal(game.specialization, null)
  game.specialize('Pyromancer')
  assert.equal(game.specialization, 'Pyromancer')
  assert.equal(game.specializationOpen, false)
  assert.equal(readSnapshot(game.snapshot()).specialization, 'Pyromancer')
})

function awakenGuardian(game = new Game()) {
  restore({ className: 'Warrior', xp: firstDungeonXp, zone: 'field' }, game)
  for (const enemy of game.enemies) game.hurtEnemy(enemy, enemy.hp)
  return game
}

test('G3: one boss clear yields one persisted roll and a single claim', () => {
  const game = awakenGuardian()
  const boss = game.enemies.at(-1)
  boss.hp = 1
  game.player.position = { x: boss.position.x, z: boss.position.z + 1.1 }
  game.castCleave()
  for (let i = 0; i < 45; i++) game.step(1 / 60)
  const cleared = game.snapshot()
  assert.equal(cleared.dungeonClears, 1)
  assert.equal(game.phase, 'cleared')
  assert.equal(cleared.unclaimedLoot.length, 1)
  const [reward] = cleared.unclaimedLoot
  game.restore(readSnapshot(cleared))
  game.returnToSpawn()
  assert.deepEqual(game.snapshot().unclaimedLoot, [reward])
  assert.equal(game.claimLoot(reward.clear), true)
  assert.equal(game.claimLoot(reward.clear), false)
  assert.equal(game.inventory[reward.item], 1)
  game.restore(readSnapshot(game.snapshot()))
  assert.equal(game.claimLoot(reward.clear), false)
})

test('G4: the checkpoint reader upgrades version 1 and rejects invalid equipment or duplicate rewards', () => {
  const base = new Game().snapshot()
  const legacy = { version: 1, zone: 'guardian', className: 'Warrior', xp: firstDungeonXp,
    fieldDefeats: [], roomCleared: true, dungeonClears: 1 }
  const migrated = readSnapshot(legacy)
  assert.equal(migrated.version, 5)
  assert.equal(migrated.unclaimedLoot.length, 1)
  assert.deepEqual(readSnapshot(legacy), migrated)
  for (const version of [2, 3, 4]) {
    assert.equal(readSnapshot({ ...base, version }).version, 5)
  }
  assert.equal(readSnapshot({ ...base, version: 99 }), null)
  assert.equal(readSnapshot({ ...base, equipment: { armor: 'guardian-plate' } }), null)
  assert.equal(readSnapshot({
    ...base, inventory: { 'guardian-plate': 1 }, equipment: { weapon: 'guardian-plate' },
  }), null)
  assert.equal(readSnapshot({
    ...base, inventory: { 'sluice-longbow': 1 }, equipment: { weapon: 'sluice-longbow' },
  }), null)
  const reward = { clear: 1, item: 'guardian-plate', dungeon: 'floodgate' }
  assert.equal(readSnapshot({ ...base, dungeonClears: 1, unclaimedLoot: [reward, reward] }), null)
})

test('G8: applying current ownership to an older checkpoint removes spent rewards and deposited equipment', () => {
  const reward = { clear: 1, item: 'floodgate-sigil', dungeon: 'floodgate', id: 'a'.repeat(32) }
  const next = { clear: 2, item: 'keeper-talisman', dungeon: 'floodgate', id: 'b'.repeat(32) }
  const game = restore({
    className: 'Mage', xp: firstDungeonXp, dungeonClears: 2, unclaimedLoot: [reward, next],
    inventory: { 'guardian-plate': 1 }, equipment: { armor: 'guardian-plate' },
  })
  const characterId = game.characterId
  assert.equal(game.claimLoot(next.clear), true)
  game.syncBackpack({}, new Set([reward.id]))
  assert.deepEqual(game.inventory, { 'keeper-talisman': 1 }, 'An in-flight claim stays in the backpack')
  assert.deepEqual(game.equipment, {})
  assert.equal(game.claimLoot(reward.clear), false)
  game.syncBackpack({ 'keeper-talisman': 1 }, new Set([reward.id, next.id]))
  assert.deepEqual(game.inventory, { 'keeper-talisman': 1 })
  assert.deepEqual(game.pendingLootClaims, [])
  assert.equal(readSnapshot(game.snapshot()).characterId, characterId)
  assert.notEqual(new Game().characterId, characterId)
})

test('G5: Arcane Bolt fires along the Mage’s facing without a selected target', () => {
  const game = restore({ className: 'Mage', xp: firstDungeonXp, zone: 'yard' })
  game.turnToward({ x: game.player.position.x + 4, z: game.player.position.z })
  game.castCleave()
  assert.equal(game.target, null)
  assert.equal(game.projectiles[0].kind, 'arcane')
  assert.ok(Math.abs(game.projectiles[0].direction.x - 1) < 0.001)
  assert.ok(Math.abs(game.projectiles[0].direction.z) < 0.001)
  game.castCleave()
  assert.equal(game.projectiles.length, 1)
})

test('G16: every class keeps basic attacking, and attack-move resumes its route after combat', () => {
  for (const className of ['Warrior', 'Mage', 'Archer']) {
    const game = restore({ className, xp: firstDungeonXp, zone: 'yard' })
    const [enemy, second] = game.enemies
    Object.assign(enemy, { position: { x: 0, z: 4.65 }, hp: 600, rooted: 99, cooldown: 99 })
    for (const other of game.enemies.slice(1)) other.hp = 0
    const start = game.player.position
    game.select(enemy)
    for (let i = 0; i < 120; i++) game.step(1 / 60)
    assert.equal(game.target, enemy)
    assert.ok(enemy.hp <= 600 - 2 * game.kit.attackDamage, className)
    game.move(start)
    assert.equal(game.target, null)

    enemy.hp = 1
    Object.assign(second, { position: { x: 0, z: 3.1 }, hp: 1, rooted: 99, cooldown: 99 })
    const destination = { x: 0, z: 1.7 }
    game.attackMove(destination)
    for (let i = 0; i < 240; i++) game.step(1 / 60)
    assert.equal(enemy.hp + second.hp, 0, className)
    assert.deepEqual(game.player.position, destination)
    assert.equal(game.target, null)
  }
})

test('G17: cursor casts use their direction, landing point or explicit target', () => {
  const mage = restore({ className: 'Mage', xp: firstDungeonXp, zone: 'yard' })
  assert.equal(mage.castCleave({ x: 3, z: mage.player.position.z }), true)
  assert.ok(mage.projectiles[0].direction.x > 0.99)
  const center = { x: 1.2, z: 5 }
  assert.equal(mage.castBurst(center), true)
  assert.deepEqual(mage.mageFields[0].center, center)
  const archer = restore({ className: 'Archer', xp: firstDungeonXp, zone: 'yard' })
  const enemy = archer.enemies[0]
  enemy.position = { x: 0, z: 4 }
  assert.equal(archer.castCleave(undefined, enemy), true)
  assert.equal(archer.playerAction.target, enemy)
  assert.equal(archer.target, null)
})

test('G9: campaign mana is spent on successful class skills, regenerates, and resets at the checkpoint', () => {
  const game = restore({ className: 'Archer', xp: maxXp, zone: 'yard', specialization: 'Warden' })
  const { cost, maximum, regeneration } = manaRules
  game.castCleave()
  assert.equal(game.mana, maximum, 'Missing a target spends nothing')
  assert.equal(game.castBurst({ x: 0, z: 100 }), false)
  assert.equal(game.useSpecialization({ x: 0, z: 100 }), false)
  assert.equal(game.mana, maximum)
  assert.equal(game.castBurst({ x: 0, z: 4 }), true)
  assert.equal(game.mana, maximum - cost.burst)
  assert.equal(game.castBurst({ x: 0, z: 4 }), false)
  assert.equal(game.useMastery(), true)
  assert.equal(game.useSpecialization({ x: 0, z: 4 }), true)
  assert.equal(game.mana, maximum - cost.burst - cost.mastery - cost.specialization)
  assert.equal(game.canCast('cleave'), false)
  game.step(1 / 60)
  assert.ok(Math.abs(game.mana - (10 + regeneration / 60)) < 1e-9)
  game.returnToSpawn()
  assert.equal(game.mana, maximum)
  assert.equal(Object.hasOwn(game.snapshot(), 'mana'), false)
})

test('G10: Dodge clips at obstacles and avoids hits only during its movement', () => {
  const game = awakenGuardian()
  const boss = game.enemies.at(-1)
  const strike = {
    center: { ...game.player.position }, radius: 9, remaining: 0, duration: 1, damage: 28,
  }
  boss.active = true
  boss.strike = { ...strike }
  const hp = game.player.hp
  game.castCleave()
  assert.equal(game.dodge({ x: 0, z: 0 }), true)
  assert.equal(game.dodgeCooldown, dodgeRules.cooldown)
  assert.equal(game.playerAction.kind, 'dodge', 'Dodge interrupts the cast windup')
  assert.equal(game.dodge(), false)
  game.step(1 / 60)
  assert.equal(game.player.hp, hp)
  for (let i = 0; i < 15; i++) game.step(1 / 60)
  boss.strike = { ...strike }
  game.step(1 / 60)
  assert.equal(game.player.hp, hp - strike.damage)
  assert.equal(game.canDodge, false)
  game.returnToSpawn()
  assert.equal(game.canDodge, true)

  const obstacle = restore({ className: 'Mage', xp: firstDungeonXp, zone: 'yard' })
  const origin = { x: -8, z: 0 }
  obstacle.player.position = origin
  assert.equal(obstacle.dodge({ x: 8, z: 0 }), true)
  for (let i = 0; i < 15; i++) obstacle.step(1 / 60)
  assert.ok(obstacle.player.position.x > origin.x && obstacle.player.position.x < -6.86)
  assert.equal(obstacle.region.navigation.clearLine(origin, obstacle.player.position), true)
  const lab = new Game(true)
  assert.equal(lab.dodge(), true)
  assert.equal(lab.useAbility('frostLance'), false)
  for (let i = 0; i < 15; i++) lab.step(1 / 60)
  assert.equal(lab.useAbility('frostLance'), true)
  assert.equal(lab.mana, manaRules.maximum)
})

test('G11: campaign cues follow attack beats, evasion, and completed reward actions', () => {
  const sounds = []
  const game = new Game(false, cue => sounds.push(cue))
  awakenGuardian(game)
  sounds.length = 0
  const boss = game.enemies.at(-1)
  game.player.position = { x: boss.position.x, z: boss.position.z + 3.8 }
  boss.active = true
  boss.cooldown = 0
  game.step(1 / 60)
  assert.deepEqual(sounds, ['guardian-sweep-windup'])
  assert.equal(game.dodge(), true)
  assert.deepEqual(sounds, ['guardian-sweep-windup'], 'Empty dodges have no evade cue')
  const strike = { ...boss.strike, remaining: 0 }
  boss.strike = { ...strike }
  game.step(1 / 60)
  boss.strike = { ...strike }
  game.step(1 / 60)
  assert.deepEqual(sounds, ['guardian-sweep-windup', 'guardian-impact', 'dodge-evade', 'guardian-impact'])
  boss.cooldown = 0
  game.step(1 / 60)
  assert.equal(sounds.at(-1), 'guardian-rune-windup')

  restore({ className: 'Warrior', xp: firstDungeonXp, zone: 'field', dungeonClears: 1,
    unclaimedLoot: [{ clear: 1, item: 'floodgate-sigil', dungeon: 'floodgate' }] }, game)
  game.enemies.forEach(enemy => game.hurtEnemy(enemy, enemy.hp))
  assert.equal(game.claimLoot(1), true)
  assert.equal(game.claimLoot(1), false)
  assert.deepEqual(sounds.slice(-2), ['passage-open', 'loot-claimed'])
})

test('G6: showcase spells stay in the Lab and zero cooldown still owns one live cast per spell', () => {
  const campaign = restore({ className: 'Mage', xp: firstDungeonXp, zone: 'yard' })
  assert.equal(campaign.useAbility('prismCathedral'), false)
  assert.equal(gen2Vol2SpellIds.length, 10)
  const shotsByBank = { gen2: gen2SpellIds, 'gen2-vol2': gen2Vol2SpellIds }
  for (const [bank, ids] of Object.entries(shotsByBank)) {
    for (const id of ids) {
      assert.equal(gen2BankFor(id), bank)
      assert.equal(campaign.useAbility(id), false)
    }
  }
  assert.equal(campaign.useAbility('abyssalMaw'), false)
  assert.equal(campaign.useAbility('pyreCrown'), false)
  assert.equal(campaign.useAbility('fireBoost'), false)
  const lab = new Game(true)
  for (const id of gen2Vol2SpellIds) {
    assert.equal(lab.useAbility(id, { x: 2, z: 2 }), true)
    assert.equal(lab.useAbility(id, { x: 2, z: 2 }), false)
    assert.deepEqual(lab.abilityBook.casts.at(-1).end, { x: 2, z: 2 })
  }
  assert.equal(lab.useAbility('prismCathedral'), true)
  assert.equal(lab.useAbility('prismCathedral'), false)
  lab.abilityBook.setCooldownDuration('prismCathedral', 0)
  assert.equal(lab.useAbility('prismCathedral'), true)
  assert.equal(lab.abilityBook.casts.filter(cast => cast.id === 'prismCathedral').length, 1)
  assert.equal(lab.useAbility('pyreCrown', { x: 2, z: 2 }), true)
  assert.equal(lab.useAbility('pyreCrown', { x: 2, z: 2 }), false)
  const cast = lab.abilityBook.casts.find(cast => cast.id === 'pyreCrown')
  assert.deepEqual(cast.end, { x: 2, z: 2 })
  const facing = lab.player.facing
  assert.equal(lab.useAbility('fireBoost', { x: -5, z: -4 }), true)
  const boost = lab.abilityBook.casts.find(cast => cast.id === 'fireBoost')
  assert.deepEqual(boost.end, boost.origin)
  assert.equal(lab.player.facing, facing)
  lab.returnToSpawn()
  assert.equal(lab.abilityBook.casts.length, 0)
  assert.equal(lab.abilityBook.cooldownDuration('prismCathedral'), 0)
})

test('G6: drawn spells clip routes and deal damage once at impact in the Lab', async () => {
  const { drawnPathLength, prepareDrawnPath } = await vite.ssrLoadModule('/src/path-casting.ts')
  const { yardNavigation } = await vite.ssrLoadModule('/src/navigation.ts')
  const campaign = restore({ className: 'Mage', xp: firstDungeonXp, zone: 'yard' })
  for (const [id, damage] of [['fireTrail', 52], ['waterSurge', 46], ['faultLine', 60]]) {
    assert.equal(campaign.beginDrawnSpell(id), false)
    assert.equal(campaign.useDrawnSpell(id, [{ x: 0, z: 0 }]), false)

    const lab = new Game(true)
    assert.equal(lab.useAbility(id), false)
    assert.equal(lab.beginDrawnSpell(id), true)
    assert.equal(lab.useDrawnSpell(id, [{ x: 0, z: 5.7 }]), false)
    assert.equal(lab.abilityBook.cooldown(id), 0)
    const enemy = lab.enemies[0]
    const health = enemy.hp
    assert.equal(lab.useDrawnSpell(id, [{ x: 0, z: 4 }, { x: -1.5, z: 1.5 }, enemy.position]), true)
    const [cast] = lab.abilityBook.casts
    assert.equal(cast.id, id)
    assert.deepEqual(cast.end, enemy.position)
    assert.ok(cast.path.length > 4)
    assert.equal(enemy.hp, health)
    assert.equal(lab.useDrawnSpell(id, [{ x: 0, z: 3 }]), false)
    lab.impactDrawnSpell(cast)
    assert.equal(enemy.hp, health - damage)
    lab.impactDrawnSpell(cast)
    assert.equal(enemy.hp, health - damage)
  }

  const blocked = prepareDrawnPath({ x: -8, z: 0 }, [{ x: -2, z: 0 }], yardNavigation, 12)
  assert.ok(blocked.at(-1).x < -6.2)
  assert.ok(yardNavigation.clearShot(blocked[0], blocked.at(-1)))
  const capped = prepareDrawnPath({ x: 0, z: 7 }, [{ x: 0, z: -9 }], yardNavigation, 12)
  assert.equal(drawnPathLength(capped), 12)
})

test('G7: navigation detours around blockers while direct projectiles remain obstructed', async () => {
  const { createNavigation } = await vite.ssrLoadModule('/src/navigation.ts')
  const world = createNavigation([{ x: 0, z: 0, width: 2, depth: 4 }])
  const start = { x: -4, z: 0 }
  const end = { x: 4, z: 0 }
  assert.equal(world.clearShot(start, end), false)
  const path = world.findPath(start, end)
  assert.ok(path.length > 1)
  assert.deepEqual(path.at(-1), end)
  assert.ok(path.every((point, index) => world.clearLine(index === 0 ? start : path[index - 1], point)))
})

test('G12: the north camp offers a covered Sentinel approach and an exposed Hexer approach', () => {
  const options = [
    { point: { x: -2.8, z: -3 }, exposed: false },
    { point: { x: 3.8, z: -4 }, exposed: true },
  ]
  for (const { point, exposed } of options) {
    const fieldDefeats = fieldCamps.slice(0, 2).flatMap(camp => camp.enemies.map(enemy => enemy.id))
    const game = restore({ className: 'Warrior', xp: 255, zone: 'field', fieldDefeats })
    const { navigation } = game.region
    const [sentinel, ...hexers] = game.enemies
    assert.equal(navigation.clearLine(point, sentinel.position), !exposed)
    assert.ok(hexers.every(hexer => navigation.clearShot(point, hexer.position) === exposed))
    game.player.position = point
    game.step(1 / 60)
    assert.equal(sentinel.active, !exposed)
    assert.ok(hexers.every(hexer => hexer.active === exposed))
    assert.equal(game.enemies.some(enemy => enemy.kind === 'guardian'), false)
  }
})

test('G13: Veyr’s beam stops at cover and a marked pier burns during recovery', async () => {
  const { crucibleTiming } = await vite.ssrLoadModule('/src/crucible.ts')
  const game = new Game(false, undefined, 'Warrior')
  const health = game.player.hp
  const veyr = game.enemies[0]
  assert.equal(game.usesCampaignSaves, false)
  assert.equal(readSnapshot(game.snapshot()).zone, 'city')
  for (const sentry of game.enemies.slice(1)) game.hurtEnemy(sentry, sentry.hp)
  game.player.position = { x: 0, z: 4.65 }
  game.step(0.4)
  assert.equal(veyr.strike.pattern, 'crucible-beam')
  assert.ok(veyr.strike.beam.end.z < 2.5, 'The beam ends at the pier before reaching the player')
  game.step(crucibleTiming.beam)
  assert.equal(game.player.hp, health)
  assert.equal(veyr.lastPattern, 'crucible-beam')
  game.step(crucibleTiming.afterBeam)
  assert.equal(veyr.strike.pattern, 'crucible-mark')
  assert.deepEqual(veyr.strike.center, { x: 0, z: 2.5 })
  game.player.position = { x: 3.6, z: 2.5 }
  game.step(crucibleTiming.mark)
  assert.equal(game.player.hp, health)
  assert.equal(veyr.cooldown, crucibleTiming.recovery)
  assert.ok(game.crucibleSeal)
  game.player.position = { x: 0, z: 4.65 }
  game.step(0.6)
  assert.ok(game.player.hp < health, 'Re-entering the marked ground during recovery deals damage')
  game.returnToSpawn()
  assert.equal(game.crucibleSeal, null)
  assert.equal(game.player.hp, health)
  for (const sentry of game.enemies.slice(1)) game.hurtEnemy(sentry, sentry.hp)
  game.player.position = { x: 3, z: 3.15 }
  game.step(0.4)
  game.step(crucibleTiming.beam)
  assert.equal(game.player.hp, health - 36, 'The exposed lane takes beam damage')

  const xp = game.xp
  game.hurtEnemy(game.enemies[0], 1000)
  assert.equal(game.phase, 'cleared')
  assert.equal(game.xp, xp)
  assert.deepEqual(game.unclaimedLoot, [])
})

test('G14: five sentries gate the bridge, and navigation keeps movement above the lava', async () => {
  const { crucibleBridge, crucibleChamber, crucibleEntranceHalfWidth } = await vite.ssrLoadModule('/src/crucible.ts')
  const { travelDistance } = await vite.ssrLoadModule('/src/archery.ts')
  const game = new Game(false, undefined, 'Mage')
  const sentries = game.enemies.filter(enemy => enemy.kind === 'demon')
  const boss = game.enemies[0]
  const entrance = { x: 0, z: 27 }
  const arena = { x: 0, z: 7 }
  assert.equal(sentries.length, 5)
  assert.ok(game.crucibleGateClosed)
  assert.deepEqual(game.region.navigation.findPath(entrance, arena), [])
  assert.equal(travelDistance({ position: { x: 0, z: 37 }, direction: { x: 0, z: -1 } }, 6, game.region.navigation.clearShot), 6)
  game.player.position = arena
  game.step(0.5)
  assert.equal(boss.active, false)
  for (const sentry of sentries) game.hurtEnemy(sentry, sentry.hp)
  assert.equal(game.crucibleGateClosed, false)
  assert.equal(game.phase, 'fighting')
  assert.deepEqual(game.region.navigation.findPath(entrance, arena), [arena])
  const flank = { x: crucibleChamber.halfWidth - 1, z: 5 }
  assert.deepEqual(game.region.navigation.findPath(arena, flank), [flank])
  assert.ok(game.region.navigation.walkablePoint({ x: flank.x, z: entrance.z }).x < crucibleEntranceHalfWidth)
  assert.ok(game.region.navigation.clearLine({ x: flank.x, z: 0 }, { x: flank.x, z: crucibleChamber.back + 1 }))
  const bridge = { x: 0, z: (crucibleBridge.far + crucibleBridge.near) / 2 }
  assert.equal(game.region.navigation.clearLine(bridge, { x: 10, z: bridge.z }), false)
  game.player.position = entrance
  game.player.hp = 32
  game.move(arena)
  for (let i = 0; i < 215; i++) game.step(1 / 60)
  assert.equal(game.player.hp, game.player.maxHp)
  game.returnToSpawn()
  assert.ok(game.crucibleGateClosed)
  assert.equal(game.enemies.filter(enemy => enemy.kind === 'demon' && enemy.hp).length, 5)
})

test('G21: the Crucible entrance fire warns before damage and stops when the gate opens', async () => {
  const { crucibleFireLane: lane } = await vite.ssrLoadModule('/src/crucible.ts')
  const game = new Game(false, undefined, 'Mage')
  const step = frames => { for (let i = 0; i < frames; i++) game.step(1 / 60) }
  for (const enemy of game.enemies) enemy.stagger = 10
  step(30)
  assert.equal(game.crucibleFireAge, undefined)
  game.player.position = { x: lane.x, z: lane.z }
  step(60)
  assert.ok(game.crucibleFireAge < lane.warning)
  assert.match(game.notice, /Step off the marked lane/)
  assert.equal(game.player.hp, game.player.maxHp)
  game.move({ x: lane.x + lane.width, z: lane.z })
  step(60)
  assert.ok(game.crucibleFireAge >= lane.warning)
  assert.equal(game.player.hp, game.player.maxHp)
  game.move({ x: lane.x, z: lane.z })
  step(50)
  assert.ok(game.player.hp < game.player.maxHp)
  for (const sentry of game.enemies.filter(enemy => enemy.kind === 'demon')) game.hurtEnemy(sentry, sentry.hp)
  assert.equal(game.crucibleFireAge, undefined)
  const hp = game.player.hp
  step(30)
  assert.equal(game.player.hp, hp)
  game.returnToSpawn()
  assert.equal(game.crucibleFireAge, undefined)
  assert.equal(game.player.hp, game.player.maxHp)
})

test('G18: Storm Dragon earns fragments once per target per cast and scales the next cast', () => {
  const game = new Game(false, undefined, 'Mage')
  game.appearance = 'storm-dragon'
  const [boss, foe] = game.enemies
  game.enemies = [boss, foe]
  foe.stagger = 4
  game.player.position = { x: 0, z: 34 }
  foe.position = { x: 0, z: 31 }
  const start = { ...game.player.position }
  const base = game.stormPower
  const step = seconds => { for (let i = 0; i < Math.round(seconds * 60); i++) game.step(1 / 60) }
  assert.equal(game.canCast('cleave'), false)
  assert.equal(game.useStormSkill('q', { x: 0, z: 30 }), true)
  assert.equal(game.move({ x: 3, z: 34 }), false)
  const oldHealth = foe.hp
  step(0.80)
  assert.equal(game.starFragments, 1)
  assert.ok(foe.hp < oldHealth - base.beamDamage)
  assert.deepEqual(game.player.position, start)
  assert.ok(game.stormPower.beamRange > base.beamRange)
  assert.ok(game.stormPower.flightRange > base.flightRange)
  assert.ok(game.stormPower.wellRadius > base.wellRadius)
  assert.ok(game.stormPower.starRadius > base.starRadius)
  assert.ok(game.stormPower.starDamage > base.starDamage)
  step(0.82)
  assert.equal(game.useStormSkill('w', { x: 9, z: 34 }), true)
  assert.equal(game.playerAction.kind, 'storm-flight')
  step(0.74)
  assert.ok(game.player.position.x > base.flightRange)
  assert.equal(game.starFragments, 1)

  game.returnToSpawn()
  assert.equal(game.starFragments, 1)
  const wellTarget = game.enemies[1]
  game.enemies = [wellTarget]
  game.player.position = { x: 0, z: 35 }
  wellTarget.position = { x: 1.85, z: 30 }
  wellTarget.stagger = 4
  const center = { x: 0, z: 30 }
  assert.equal(game.useStormSkill('e', center), true)
  step(0.66)
  assert.ok(wellTarget.position.x < 1)
  assert.equal(game.starFragments, 2)

  game.returnToSpawn()
  const sentry = game.enemies[1]
  game.enemies = game.enemies.slice(0, 2)
  sentry.stagger = 1
  game.enemies[0].stagger = 1
  game.player.position = { x: 0, z: 35 }
  sentry.position = { x: 0, z: 30 }
  sentry.hp = 180
  game.enemies[0].position = { x: 0, z: 30.8 }
  assert.equal(game.useStormSkill('r', center), true)
  step(0.70)
  assert.equal(game.starFragments, 2)
  step(0.25)
  assert.ok(sentry.hp < 180 && sentry.stagger > 1.8)
  assert.ok(game.enemies[0].hp < boss.maxHp && game.enemies[0].stagger > 0.5)
  assert.equal(game.starFragments, 4)
  assert.ok(game.stormCooldowns.r > 40)
})

test('G19: Star Fragments persist into the outdoor boss fight and reset when leaving the field', () => {
  const game = restore({ appearance: 'storm-dragon', className: 'Mage', xp: firstDungeonXp, zone: 'field' })
  game.starFragments = 8
  for (const enemy of game.enemies) game.hurtEnemy(enemy, enemy.hp)
  assert.equal(game.enemies.at(-1).kind, 'guardian')
  assert.equal(game.starFragments, 8)
  assert.equal(Object.hasOwn(game.snapshot(), 'starFragments'), false)
  game.enter('city')
  assert.equal(game.starFragments, 0)
  game.starFragments = 3
  game.restore(game.snapshot())
  assert.equal(game.starFragments, 0)
  const lab = new Game(true)
  lab.configureLabCharacter(game.snapshot())
  assert.equal(lab.hasStormKit, true)
  assert.equal(lab.canUseStormSkill('q'), true)
})

test('Storm VFX presets round-trip visual settings and reject invalid values', async () => {
  const { decodeStormLooks, encodeStormLooks, newStormLooks } = await vite.ssrLoadModule('/src/storm-vfx-tuning.ts')
  const look = newStormLooks()
  Object.assign(look.r, { color: '#f45be8', scale: 1.8, glow: 1.4, particles: 0.2 })
  Object.assign(look.r.detail, { debrisSpread: 2, waveTint: '#a470ff' })
  assert.deepEqual(decodeStormLooks(encodeStormLooks(look)), look)
  assert.notEqual(newStormLooks().r.color, look.r.color)
  assert.equal(newStormLooks().r.detail.debrisSpread, 1)
  const legacy = Object.fromEntries(Object.entries(look).map(([key, { detail, ...base }]) => [key, base]))
  const upgraded = decodeStormLooks(JSON.stringify({ format: 'floodgate-storm-vfx', version: 1, looks: legacy }))
  assert.equal(upgraded.r.color, look.r.color)
  assert.deepEqual(upgraded.r.detail, newStormLooks().r.detail)
  assert.equal(decodeStormLooks(encodeStormLooks({ ...look, r: { ...look.r, detail: { ...look.r.detail, debrisSpread: 99 } } })), null)
  assert.equal(decodeStormLooks(encodeStormLooks({ ...look, q: { ...look.q, detail: { ...look.q.detail, coreTint: 'red' } } })), null)
  assert.equal(decodeStormLooks(encodeStormLooks({ ...look, r: { ...look.r, scale: 99 } })), null)
  assert.equal(decodeStormLooks(encodeStormLooks({ ...look, r: { ...look.r, color: 'transparent' } })), null)
  assert.equal(decodeStormLooks('{"format":"floodgate-storm-vfx","version":2,"looks":{}}'), null)
  assert.equal(decodeStormLooks('broken'), null)
})

test('Spell Lab keeps the copied class kit and showcase spells independent', () => {
  const lab = new Game(true)
  lab.configureLabCharacter({ className: 'Mage', xp: maxXp, specialization: 'Pyromancer', equipment: {} })
  assert.equal(lab.canUseMastery, true)
  assert.equal(lab.canUseSpecialization, true)
  assert.equal(lab.castCleave({ x: 0, z: -2 }), true)
  assert.equal(lab.mana, manaRules.maximum - manaRules.cost.cleave)
  assert.equal(lab.useAbility('frostLance', { x: 0, z: -2 }), true)
  assert.equal(lab.mana, manaRules.maximum - manaRules.cost.cleave)
  lab.configureLabCharacter({ className: 'Mage', xp: 0, specialization: null, equipment: {}, appearance: 'storm-dragon' })
  assert.equal(lab.canCast('cleave'), false)
  assert.equal(lab.useStormSkill('q', { x: 0, z: -2 }), true)
  assert.equal(lab.useAbility('frostLance'), false)
  lab.starFragments = 2
  lab.returnToSpawn()
  assert.equal(lab.starFragments, 0)
  assert.equal(lab.canUseStormSkill('r'), true)
  assert.equal(lab.usesCampaignSaves, false)
})

test('G20: the playground connects three rooms and isolates its hazard and reset from campaign progression', async () => {
  const { createPlayground, playgroundHazard } = await vite.ssrLoadModule('/src/playground.ts')
  for (const layout of ['wide', 'narrow']) {
    const playground = createPlayground(layout, 'fire')
    const game = new Game(false, undefined, undefined, { ...playground, className: 'Archer' })
    const navigation = game.region.navigation
    const corner = { x: 7, z: -17 }
    assert.equal(navigation.clearLine(corner, corner), layout === 'wide')
    assert.equal(navigation.clearShot({ x: 0, z: 2 }, { x: 0, z: -4 }), false)
    assert.equal(navigation.clearShot({ x: 4, z: 2 }, { x: 4, z: -4 }), true)
    const bossPosition = game.enemies.find(enemy => enemy.kind === 'guardian').position
    assert.ok(navigation.findPath(game.player.position, bossPosition).length > 1)
    assert.equal(game.usesCampaignSaves, false)
    assert.equal(game.playgroundLane, undefined)
    assert.equal(game.className, 'Archer')

    game.player.position = { x: 0, z: -10 }
    game.step(1 / 60)
    assert.equal(game.playgroundLane.warning, true)
    const hp = game.player.hp
    for (let frame = 0; frame < 80; frame++) game.step(1 / 60)
    assert.equal(game.playgroundLane.warning, false)
    assert.ok(game.player.hp < hp)
    const xp = game.xp
    for (const enemy of game.enemies) game.hurtEnemy(enemy, enemy.hp)
    assert.equal(game.phase, 'cleared')
    assert.equal(game.playgroundLane, undefined)
    assert.equal(game.xp, xp)
    assert.deepEqual(game.unclaimedLoot, [])
    game.returnToSpawn()
    assert.deepEqual(game.player.position, playground.region.spawn)
    assert.equal(game.player.hp, game.player.maxHp)
    assert.equal(game.playgroundLane, undefined)
  }
  assert.ok(playgroundHazard('water', 2.8, 4).z > playgroundHazard('water', 1.6, 4).z)
  assert.equal(playgroundHazard('fire', 2.8, 4).z, playgroundHazard('fire', 1.6, 4).z)
  const dragon = new Game(false, undefined, undefined,
    { ...createPlayground('wide', 'water'), className: 'Mage', stormDragon: true })
  assert.equal(dragon.canUseStormSkill('q'), true)
  dragon.starFragments = 3
  dragon.returnToSpawn()
  assert.equal(dragon.starFragments, 0)
})

test('G22: the Water Dungeon teaches the sweep before repeating it in a boss encounter', async () => {
  const { createWaterDungeon, waterBossId } = await vite.ssrLoadModule('/src/playground.ts')
  const cues = []
  const game = new Game(false, cue => cues.push(cue), undefined, { ...createWaterDungeon(), className: 'Mage' })
  const step = frames => { for (let i = 0; i < frames; i++) game.step(1 / 60) }
  const hall = { x: 0, z: 6 }
  const arena = { x: 0, z: -9 }
  const boss = game.enemies.find(enemy => enemy.id === waterBossId)
  assert.equal(game.usesCampaignSaves, false)
  assert.equal(game.waterSweep, undefined)
  assert.deepEqual(game.region.navigation.findPath(hall, arena), [])
  game.hurtEnemy(boss, 20)
  assert.equal(boss.hp, boss.maxHp)
  for (const enemy of game.enemies) enemy.stagger = 15
  game.player.position = hall
  step(60)
  assert.equal(game.waterSweep.phase, 'warning')
  assert.equal(game.player.hp, game.player.maxHp)
  step(120)
  assert.equal(game.player.hp, game.player.maxHp - 12)
  for (const enemy of game.enemies) if (enemy !== boss) game.hurtEnemy(enemy, enemy.hp)
  assert.equal(game.waterGateClosed, false)
  assert.equal(game.waterSweep, undefined)
  assert.deepEqual(game.region.navigation.findPath(hall, arena), [arena])
  game.player.position = arena
  step(142)
  assert.equal(game.waterSweep.phase, 'sweeping')
  assert.ok(game.dodge({ x: -5, z: arena.z }))
  step(30)
  assert.equal(game.player.hp, game.player.maxHp)
  assert.ok(cues.includes('dodge-evade'))
  step(70)
  assert.equal(game.waterSweep.phase, 'recovery')
  assert.equal(boss.strike, null)
  game.player.position = arena
  game.targetEnemy(boss)
  assert.equal(game.target, boss)
  step(40)
  assert.ok(boss.hp < boss.maxHp)
  const xp = game.xp
  game.hurtEnemy(boss, boss.hp)
  assert.equal(game.phase, 'cleared')
  assert.equal(game.waterSweep, undefined)
  assert.deepEqual(game.unclaimedLoot, [])
  assert.equal(game.xp, xp)
  game.returnToSpawn()
  assert.ok(game.waterGateClosed)
  assert.equal(game.waterSweep, undefined)
})
