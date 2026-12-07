# Floodgate preproduction

Floodgate is a single-player, isometric action RPG built in Three.js for desktop browsers. You choose your class, start in Floodgate City, and learn combat in the Briarfields before facing the Stone Guardian. The reward gives you a reason to improve your build or replay with another class.

The campaign draws on the progression loop of Warcraft III custom ORPG maps such as *Twilight’s Eve Evo*. Floodgate’s own levels use original layouts, enemy encounters, and rewards. The preproduction review follows the book’s questions about what players do, what they should learn or feel, and which ideas to test before committing to final art. [The Level Design Book · Pre-production](https://book.leveldesignbook.com/process/preproduction)

## Campaign loop and scope

Choose Warrior, Mage, or Archer in Floodgate City. Follow the north gate to the Briarfields, clear three camps, and defeat the Stone Guardian in the same outdoor zone. Claim its random reward and equip it, store it in the shared City Vault, or replay with another class. Strength, Agility, Intelligence, and other stats affect combat, and some items grant active or passive effects.

The Briarfields is the outdoor starting zone. Save & Load, the shared City Vault, class mastery, and two specializations per class are available. Storm Dragon has four active skills and Star Fragments. Finish and balance the solo route before evaluating AI companions or online co-op. [Project status](../../PROJECT-STATUS.md) · [Campaign mechanics](campaign-mechanics.md) · [First playable chapter](first-playable-chapter.md) · [Storm Dragon](storm-dragon.md)

The first dungeon is the Sunken Crucible. The City Portal opens it after the Stone Guardian falls. Veyr is its boss. His beam rewards using cover, and his Burning Seal forces the player to move when that cover becomes dangerous. [Sunken Crucible](sunken-crucible.md)

## Design pillars

1. **Progression you can feel.** Your class shapes how you fight from the start. A new skill gives you a new answer to a problem. A good drop can change your build or make a different character worth trying.
2. **Bosses you can learn.** Telegraphs, cover, spacing, and recovery windows reward paying attention and timing attacks. After a failed attempt, a player should be able to explain what hit them and what they’ll try next.
3. **Short approaches with a purpose.** Most routes to the boss are easy to follow. Enemy packs and terrain should prepare the player for the boss, teach a combat decision, or change how the player approaches the room. Add levers and detours where they affect the route or fight.

The [noun–verb diagram](noun-verb-diagram.md) maps the player’s combat and progression loop. The [combat playground and elemental dungeon notes](playground-and-elemental-dungeons.md) record the level experience goals and finale direction.

Use the [level design guidelines](level-design-guidelines.md) to turn these decisions into a brief and pacing plan for each new map.

## Briarfields pacing, worldbuilding, and assets

| Encounter | What the player should learn or do |
| --- | --- |
| **East camp** | Start a basic attack order and learn how your class closes into range. |
| **West camp** | Spot a melee windup or ground mark and Dodge before committing to an attack. |
| **North camp** | Take the covered approach to separate the Sentinel from the Hexers, or take the open lane to target the Hexers directly. |
| **Stone Guardian** | Read the telegraph, dodge or reposition, then spend the recovery window dealing damage. |
| **Reward** | Collect the drop and decide whether to equip it, move it to the vault, or replay. |

Use the camps, trail, rock cover, and old stone markers to connect the three lessons to the outdoor Guardian clearing. Reuse existing rigs, animation, and effects where they fit. Give the boss a readable silhouette and a distinct visual and sound cue for each attack. Tune effects in the Spell Lab and check their readability in the live encounter. [Game assets](game-assets.md)

## Proposed additions and priorities

| Area | Direction |
| --- | --- |
| **Map and travel** | Keep the city portal ready for future destinations. Revisit a map when the world needs more navigation help. |
| **Item codex and loot filter** | Open **Inventory → Possible Drops** for the Stone Guardian’s items, stats, effects, and odds for the active character. Revisit filtering when drop volume makes sorting a recurring chore. |
| **Quests** | Guide the player from the Briarfields camps to the Stone Guardian, then back to the City Portal to enter Sunken Crucible. Inside, defeat the five Cinder Sentries to open the lava bridge, cross to Veyr, defeat him, claim his loot, and return through the victory portal. [Sunken Crucible](sunken-crucible.md) |
| **Camera and spell range** | Keep the fixed-angle camera and zoom. Use the Spell Lab to test range rings and distance markers. Keep Normal Cast previews available in combat. |
| **Enemy and item testing** | In Spell Lab, open **Lab Catalog** to preview enemy and gear models, spawn enemy groups with custom health, armor, damage, and spells from any Spell Lab bank, and equip test gear. Use native attacks alongside assigned spells or test the assigned spells in isolation. Combat and both Gen 2 banks use authored effects. Path Casting, Cinematic, and Linear Ext use hostile practice effects. Hitbox and roster changes stay in the current Lab session and survive encounter restarts. [Spell Lab](../../PROJECT-STATUS.md#skill-effects-and-the-spell-lab) |
| **Browser performance** | Set a baseline desktop or laptop and measure cold load, first-cast warm-up, and the heaviest encounter. Keep the initial payload light by loading encounter assets as needed. |

## First-chapter playtest

Run the first chapter from a fresh save at ×1 XP with each starter class. In the Briarfields, time the camps and look for hesitation over where to go, what to target, or when to Dodge. At the Stone Guardian, check which lessons the player uses again and whether the Stone Guardian drop feels worth the fight. Use these observations to decide whether any stretch needs a shorter route or an earlier skill unlock.

## Class playtest proposal · Pyromancer

Give Pyromancer a distinct fire kit that rewards placing enemies where the player wants them. Test a fire zone that controls a lane, a projectile through a clear opening, and a chance to commit damage during a boss’s recovery. Use the north camp for the lane and cover test and the Stone Guardian for the boss timing test. Use the appropriate progression checkpoint to test the full Pyromancer kit at its unlock level.

The proposed **Arcane Bolt** input is an immediate, fixed-range cast in the character’s facing direction. The projectile can miss, and the player can learn its reach in the Lab. Today it already fires without an enemy selected, and Quick Cast can turn toward an in-arena cursor before firing. **Blink** keeps the current cursor-first aim and falls back to facing when the cursor is outside the arena. [Arcane Bolt implementation](../../src/game.ts) · [Current casting controls](campaign-mechanics.md#game-controls)
