# Campaign objective and mechanics

Floodgate is a single-player isometric action RPG for desktop web browsers. Clear the three Briarfields camps and defeat the Stone Guardian in its outdoor clearing. Then return to Floodgate City and use the City Portal to enter Sunken Crucible, defeat Veyr, and claim his reward. [First playable chapter](first-playable-chapter.md) · [Sunken Crucible](sunken-crucible.md)

Players kill enemies to gain XP, level up to unlock skills, and equip drops. One pass at ×1 XP reaches level 10 before the Guardian fight and level 12 after it. Guardian loot gives players a reason to replay and try other classes.

| Mechanic | Campaign design |
| --- | --- |
| Space | Floodgate City is the hub. The Briarfields is the outdoor starting zone. The camps and outdoor clearing use terrain, enemies, and hazards to make the player choose a route and position. |
| Movement | Click a destination to walk there along a path around obstacles. Use Dodge to get clear of an attack quickly. Mage’s Blink and Archer’s Backstep provide additional movement options once unlocked. |
| Combat resources | Health determines survival, armor reduces incoming damage, and shields absorb it. Mana pays for class skills, and individual cooldowns determine when those skills are ready again. |
| Actions | Select an enemy for auto-attacks, cast a class skill, place an aimed ability, use an equipped trinket, or interact with a landmark. Each skill has its own targeting and timing rules. |
| Recovery and progression | Each first-time Briarfields kill restores up to 14 health and awards XP. Entering or retrying the field restores health and mana. Clearing the camps awakens the Guardian. Each Guardian clear awards XP and a gear roll. Gear can be equipped or stored in the City Vault for another character. |
| Player skills | Read telegraphs, dodge, manage distance, prioritize targets, and time attacks and cooldowns. |
| Chance | Bosses roll from weighted loot tables. The same clear keeps its roll when reloaded. Boss loot can be saved for another character. |

Under **Inventory → Possible Drops**, the Stone Guardian’s codex lists each item, its stats and effects, and its chance per clear for the active character. For Archers, the Guardian’s two weapon rolls both produce the Sluice Longbow and appear as one 40% entry.

## Gameplay

The east and west camps introduce sustained attacks and Dodge. In the north camp, the rock blocks the Hexers’ view from the left while the melee Sentinel can approach. The open lane to the right gives the player a clear shot at the Hexers. The Stone Guardian’s hammer sweep and marked runes combine movement with openings to attack. Play the route at ×1 XP with each starting class before expanding it.

### Single-player scope and future party play

Finish the full campaign as a single-player game before revisiting party play. Design and balance the Briarfields and Guardian for one player. AI companions and online co-op are optional directions to consider after the solo campaign is complete.

For an AI companion playtest, try the north camp and Stone Guardian with one ally that can follow the player and attack their target. The encounter can run locally with browser-local saves. Check whether splitting the guard and caster creates a useful choice and whether the Guardian's telegraphs stay readable when either party member can draw an attack.

An online prototype could use a private two-player room, an invite link, temporary guest sessions, and preset characters. Each browser would send move, target, and cast commands over a secure WebSocket and render the state sent back by a single server-run encounter. Validate commands and test disconnects, rejoining, retries, and combat timing under latency. Use one encounter to test the experience before choosing how online progression should work.

If online runs later award lasting XP or gear, decide who owns each character and where clears, loot claims, and vault transfers live. A durable player identity allows recovery and cross-device play. Server-owned records would let both players keep their own rewards and prevent a retry or reconnect from paying out the same clear twice. The [current architecture](../../ARCHITECTURE.md#structural-decisions-and-ownership) uses browser-local campaign saves.

## Dodge and mana

Every campaign character can dodge up to 3.4 units along a straight, walkable route. A dodge interrupts the current attack or cast animation and avoids incoming damage during its 0.24 seconds of movement. The 2.5-second cooldown starts when the dodge begins. A blocked dodge that cannot start leaves the cooldown ready.

All campaign classes have 100 mana and regenerate 6 per second while alive. The starter skills cost 15 and 25 mana, mastery costs 30, and specialization costs 35. A successful cast spends mana and starts its skill cooldown. Auto-attacks, Dodge, and active trinkets are free. Entering or retrying a room refills mana and clears the dodge cooldown. The Spell Lab uses its own cast rules.

## Class skills and hotbar

The target for each playable class is **eight active class skills available together on the hotbar**, including **one ultimate with a longer cooldown**, plus **two class passives**. Basic attacks and universal Dodge sit outside the eight class slots. Future gear can grant its own active skills or passive effects. Gear-granted effects sit outside the class kit, and the number and placement of item buttons are open.

Give each skill a clear job so the player has a reason to choose it during a fight. When drafting a kit, consider a frequent attack, an answer for enemy packs, single-target pressure, setup or crowd control, defense, repositioning, a follow-up that rewards using another skill well, and the ultimate. Each class can fill or combine those roles in a way that fits how it fights.

This is the target for the expanded kits. Adventurer builds start with two skills and add mastery and specialization through progression. The [Storm Dragon](storm-dragon.md) is the first distinct kit pass and introduces four actives and Star Fragments.

## Enemy AI

Campaign enemies use rules to decide when to approach and when to attack. They target the player character.

1. **Sense.** Check the distance and whether there is a clear line to the player. Enemies can also become active when selected as a target or hit.
2. **Think.** If the player is in range with a clear line and the attack is ready, start the windup. If the player is out of range or behind an obstacle, find a path toward them.
3. **Act.** Follow the path or commit to the marked attack. When the attack lands, check whether the player is still in its area and whether Dodge is active.

Regular enemies have a signature attack, such as the Briar Sentinel's melee strike or the Briar Hexer's ground mark. Bosses use authored patterns that account for distance and attack sequence. The Stone Guardian uses hammer sweeps and rune marks. [Enemy decision loop](../../src/game.ts) · [Stone Guardian patterns](../../src/guardian.ts)

In the north camp playtest, check whether moving behind the rock makes the Hexer reposition and gives the player a chance to fight the Sentinel first. If the two enemies bunch up and pressure the player in the same way, adjust their placement or behavior to give each a distinct role.

## Game controls

| Input | Campaign action |
| --- | --- |
| Right click | Move to open ground or order basic attacks against an enemy. All classes close to range and keep attacking while the target is valid. |
| `A`, then left click | Attack-move toward a destination. Acquire a nearby visible enemy and resume the route after it falls. Clicking a specific enemy issues a direct attack order. |
| Left click | Interact or confirm an aimed skill or attack-move. |
| `Q` / `E` | Use the two starting class skills with the selected casting mode. |
| `Space` or **Dodge** | Dodge toward the cursor. Without a ground point under the cursor, dodge straight ahead. |
| `3` / `4` / `F` | Use the mastery skill, specialization skill, or equipped active trinket when available. |
| `Esc` / `I` / `R` | Cancel aiming, open Inventory, or return to spawn and retry as appropriate. |

Quick Cast is the default. A hotkey uses the cursor to aim a projectile, place a ground effect, or pick an enemy. Self-casts fire from the hotkey alone. Select Normal Cast in Settings to preview aimed skills and confirm with left-click. Clicking an aimed skill’s HUD button also opens its preview. Touch can tap the arena to move or attack and tap again to confirm aimed skills.

**Settings → Arena cursor** offers Crosshair, Classic Arrow, Gold Gauntlet, Runic Diamond, and High Contrast with previews. Crosshair is the default. The selected style applies to movement and aiming in Campaign and Spell Lab and is saved on the current browser.

The development Spell Lab shows the selected character’s class skills above the showcase spells. Mastery and specialization appear when the copied build has unlocked them. They use **Z** and **X** in the Lab so the bank can keep its number keys. Class skills use normal mana and cooldown rules, and showcase spells keep their independent shortcuts. A practice retry restores the encounter and resets Storm Dragon’s fragment counter.

## Camera controls

Three.js renders a 3D world with animated 3D character models loaded from GLB files. The view has a fixed-angle orthographic camera, and ordinary walking takes place on the ground plane. Scroll over the arena or click the **−** and **+** buttons to zoom. The camera frames the room at default zoom and follows the character partway as the player zooms in.

Sunken Crucible, Briarfields, and the playable Spell Lab use a centered orthographic angle and 1.18× default zoom. The camera follows the player through each area. Each view keeps its own zoom setting while playing.

Keep the fixed angle as the baseline for encounter design. Test whether players can see their character, the relevant exit, and nearby attack telegraphs at default zoom and on smaller desktop windows. Check rock occlusion in the north camp before deciding whether the camera needs additional controls.

## Display layout and fullscreen

| Decision | Player experience |
| --- | --- |
| Windowed play is the default | The game uses the browser’s available width and height. Sunken Crucible, Briarfields, and the playable Spell Lab draw edge to edge with the HUD over the world. The Spell Lab spell strip scrolls horizontally on narrower windows. In the other views, the arena takes the space between the heading and the combat HUD. Resizing the window reflows the controls and resizes the arena. |
| Fullscreen is optional | Select **Fullscreen** in the top bar to use the whole display. Settings, Inventory, and other dialogs stay accessible. Select **Exit fullscreen** or use the browser’s fullscreen exit control to return to windowed play. |
| The HUD adapts to the screen | On wide screens the campaign skill bar sits near the bottom center, with health, mana, and level on the left. On narrow screens the character status and skills stack, and top-bar actions wrap. Very short windows can scroll so the arena retains a usable height. |
| The camera adapts without stretching the scene | The same fixed-angle camera and zoom controls apply in both display modes. A wider arena can show more to the sides. Check that the character, nearby threats, and attack telegraphs stay readable on smaller windows. |
| 3D resolution scales independently of the HUD | The world renderer has a budget of 2560 × 1440 pixels, about 3.7 million pixels. A wide or high-DPI display can use a larger arena while the browser keeps HUD text and controls at its normal display resolution. Quick Cast and click-to-move continue to use the on-screen cursor position. |

See the [rendering decisions](../design-docs/rendering-and-vfx.md#viewport-and-render-resolution) for the resolution policy and the [completed display checks](../exec-plans/completed/viewport-and-fullscreen.md) for tested window sizes and fullscreen behavior.

## UX

During combat, players should be able to tell what is about to happen, what they can do, and whether their action worked. Use these checks when reviewing the camps and the Guardian.

| Principle | Floodgate check |
| --- | --- |
| Signs and feedback | Show the Guardian’s sweep before impact. Check that players can tell when a timed Dodge succeeds. |
| Clarity | Keep characters and danger zones visible at default zoom. Use shape as well as color to distinguish sweeps from rune marks. |
| Form follows function | Make usable portals, locked passages, and claimable boss chests recognizable by how they look. |
| Consistency | Reuse cues for windups, hits, and cooldowns across rooms so players can apply what they learned to new encounters. |
| Minimum workload | Keep shortcuts and mana costs visible on skill buttons. Show the next objective when it changes. |
| Error prevention and recovery | Explain when a skill is unavailable or an encounter is unavailable. Make it easy to retry after defeat. |
| Flexibility | Offer keyboard shortcuts and clickable actions. Check zoom and legibility in smaller browser windows. |

**Stone Guardian playtest:** The project owner completed the fight UX check and reported that everything was clear. In future passes, ask players what hit them, what they tried to do, and what they would change on the next attempt.

## City Vault

- Every character in the same browser profile and site origin shares one vault. Open it in Floodgate City from the campaign HUD.
- Deposit and withdraw one item at a time. Unequip gear first, or deposit a spare copy. The receiving character follows existing equip and class rules. If strong gear makes early encounters trivial in playtests, consider minimum equip levels.
- **Save & Load** lists characters separately from named checkpoints. **New character** lets you choose Warrior, Mage, or Archer at level 1. Each character earns its own levels, skills, and boss clears. At level 15, choose an advanced path from **Specialization** in Floodgate City.
- Choose **Storm Dragon** under **Appearance** to use the dragon model and its [Storm Dragon skill kit](storm-dragon.md). The appearance follows the character through checkpoints and inventory previews. Its underlying class still governs equipment eligibility and progression.
- Transfers move gear between the vault and a character’s backpack. Loading a checkpoint restores campaign progress while keeping the current backpack. Claimed rewards stay claimed.
- Checkpoint exports carry the character’s inventory at export time. The shared vault stays in the browser that owns it. For saves created before characters had IDs, the latest backpack for each class becomes the starting backpack for that class’s checkpoints.
