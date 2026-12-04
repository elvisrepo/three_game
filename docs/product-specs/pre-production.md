# Floodgate preproduction

Floodgate is a single-player, isometric action RPG built in Three.js for desktop browsers. You choose your class, start in Floodgate City, and take on harder dungeons where learning boss patterns and finding gear prepare you for the next fight.

The campaign draws on the progression loop of Warcraft III custom ORPG maps such as *Twilight’s Eve Evo*. Floodgate’s own levels use original layouts, enemy encounters, and rewards. The preproduction review follows the book’s questions about what players do, what they should learn or feel, and which ideas to test before committing to final art. [The Level Design Book · Pre-production](https://book.leveldesignbook.com/process/preproduction)

## Campaign loop and scope

Choose Warrior, Mage, or Archer at character creation. Start in Floodgate City and fight creeps in the Briarfields to reach level 10 and open Ruined Floodgate. Warrior, Mage, and Archer develop further through mastery and specialization. Class skills unlock as the player levels up. Enter a dungeon, clear the approach, learn the boss, claim a random reward from that dungeon’s loot table, then equip it, store it in the shared City Vault, or move on. Strength, Agility, Intelligence, and other stats affect combat, and some items grant active or passive effects.

The portal, local Save & Load, shared City Vault, boss loot tables, and equipment are already playable. Storm Dragon has an initial four-skill kit and Star Fragments. The first chapter ends with the Stone Guardian reward, and the planned campaign ending is Ashwing’s defeat in Embervault. Finish and balance the solo route before evaluating AI companions or online co-op. [Project status](../../PROJECT-STATUS.md) · [Campaign mechanics](campaign-mechanics.md) · [First playable chapter](first-playable-chapter.md) · [Storm Dragon](storm-dragon.md)

## Design pillars

1. **Progression you can feel.** Your class shapes how you fight from the start. A new skill gives you a new answer to a problem. A good drop can change your build or make a different character worth trying.
2. **Bosses you can learn.** Telegraphs, cover, spacing, and recovery windows reward paying attention and timing attacks. After a failed attempt, a player should be able to explain what hit them and what they’ll try next.
3. **Short approaches with a purpose.** Most routes to the boss are easy to follow. Enemy packs and terrain should prepare the player for the boss, teach a combat decision, or change how the player approaches the room. Add levers and detours where they affect the route or fight.

## Dungeon pacing, worldbuilding, and assets

| Room | What the player should learn or do |
| --- | --- |
| **Sluice** | Spot a melee windup and dodge it before committing to an attack. |
| **Cistern** | Use pillars and lanes to separate the Sentinel from the Hexer, or take the exposed approach deliberately. |
| **Stone Guardian** | Read a telegraph, dodge or reposition, then spend the recovery window dealing damage. |
| **Reward** | Claim the drop, understand its attributes or effect, and decide whether to equip it, store it, or try for another drop. |

Sketch each dungeon’s beats and block out the route before polishing models or textures. Give the place a former purpose that shapes the walkable routes, cover, and landmarks. A flooded pumping station suggests channels, raised walkways, and maintenance doors. A fire dragon melting paths through a frozen fortress could make fire and snow serve the same theme.

For each dungeon, list the terrain pieces, materials, animated mobs and boss, required windup and attack clips, spell effects, and sounds. Reuse existing character rigs and environment pieces where they fit. Give the boss a readable silhouette and a distinct visual and sound cue for each major attack. Use the Spell Lab to tune effects, then judge their readability in the actual fight. [Game assets](game-assets.md)

## Proposed additions and priorities

| Area | Direction |
| --- | --- |
| **Map and travel** | Keep the city portal for now. Add a small dungeon map showing the current room, exits, and discovered landmarks when layouts need it. Revisit walkable entrances when an approach offers a playable decision. |
| **Item codex and loot filter** | Show **Possible Drops** at each portal destination using the existing dungeon loot table. Add a loot filter when drop volume makes sorting a recurring chore. |
| **Quests** | Start with concise objectives such as reaching the Briarfields, clearing a room, or finding a route to the boss. These fit the campaign’s current approach to story. |
| **Camera and spell range** | Keep the fixed-angle camera and zoom. Use the Spell Lab to test range rings and distance markers. Keep Normal Cast previews available in combat. |
| **Enemy and item testing** | Extend the developer Lab with an enemy and model catalog for spawns, plus an item catalog to inspect and equip test gear. Use these tools to repeat the same encounter or equipment check. |
| **Browser performance** | Set a baseline desktop or laptop and measure cold load, first-cast warm-up, and the heaviest encounter. Keep the initial payload light by loading dungeon assets as needed. |

## Next playtest proposal · Pyromancer

Give Pyromancer a distinct fire kit that rewards placing enemies where the player wants them. Test a fire zone that controls a lane, a projectile through a clear opening, and a chance to commit damage during a boss’s recovery. Use the Cistern for the lane and cover test and the Stone Guardian for the boss timing test. Run the first chapter from a fresh save at ×1 XP and check where players get stuck, which room lessons they carry forward, and whether the drop feels worth the fight. Use the appropriate progression checkpoint to test the full Pyromancer kit at its unlock level.

The proposed **Arcane Bolt** input is an immediate, fixed-range cast in the character’s facing direction. The projectile can miss, and the player can learn its reach in the Lab. Today it already fires without an enemy selected, and Quick Cast can turn toward an in-arena cursor before firing. **Blink** keeps the current cursor-first aim and falls back to facing when the cursor is outside the arena. [Arcane Bolt implementation](../../src/game.ts) · [Current casting controls](campaign-mechanics.md#game-controls)
