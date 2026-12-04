# Campaign objective and mechanics

Floodgate is a single-player isometric action RPG for desktop web browsers. The campaign has no storyline. The campaign objective is to defeat Ashwing in Embervault. A campaign-complete screen is planned. Heroic Furnace is an optional challenge. The current [first playable chapter](first-playable-chapter.md) ends with the Stone Guardian reward.

Players kill mobs and bosses to gain XP, level up to unlock skills, equip drops, and clear progressively harder dungeons. Dungeon unlocks use progression and boss clears. A normal run at ×1 XP should earn enough experience to progress without repeated farming. Boss loot gives players a reason to replay and try other classes.

| Mechanic | Campaign design |
| --- | --- |
| Space | Floodgate City is the hub. The Briarfields are the starter combat zone. Dungeon rooms use terrain, enemies, and hazards to make the player choose a route and position. |
| Movement | Click a destination to walk there along a path around obstacles. Use Dodge to get clear of an attack quickly. Mage’s Blink and Archer’s Backstep provide additional movement options once unlocked. |
| Combat resources | Health determines survival, armor reduces incoming damage, and shields absorb it. Mana pays for class skills, and individual cooldowns determine when those skills are ready again. |
| Actions | Select an enemy for auto-attacks, cast a class skill, place an aimed ability, use an equipped trinket, or interact with a landmark. Each skill has its own targeting and timing rules. |
| Recovery and progression | Each first-time Briarfields kill restores up to 14 health and awards XP. Entering or retrying a room restores health and mana. Dungeon clears can open the next route, and boss clears award XP and a gear roll. Gear can be equipped or stored in the City Vault for another character. |
| Player skills | Read telegraphs, dodge, manage distance, prioritize targets, and time attacks and cooldowns. |
| Chance | Bosses roll from weighted loot tables. The same clear keeps its roll when reloaded. Boss loot can be saved for another character. |

## Gameplay

Floodgate is a single-player dungeon campaign with tactical combat. The main route progresses from the Briarfields to Ashwing, with room for players to choose their class, gear, and approach to each fight. A room should present a readable threat and give players at least two viable responses. Different approaches can emerge from how terrain, enemy behavior, and class skills interact.

The **Cistern** is the second room of Ruined Floodgate, between the Sluice and the Stone Guardian. From the entrance, the stone cover on the left blocks the Cistern Hexer’s line of sight while leaving the melee Cistern Sentinel a route to the player. The open lane to the right gives the player a line to the Hexer while both enemies can engage. In playtests, check whether players notice the two routes, choose which enemy to tackle first, and try the other approach after a failed attempt.

Give each room a job. In Ruined Floodgate, the Sluice can teach melee windups, the Cistern can test routes and target priorities around pillars, and the Stone Guardian can combine movement and openings to attack. Ashen Pumpworks adds heated lanes and Cinderlings. Embervault brings the campaign to Ashwing. Play the route from a fresh save at ×1 XP and compare Warrior, Mage, and Archer from the same progression milestone before expanding the campaign.

### Single-player scope and future party play

Finish the full campaign as a single-player game before revisiting party play. Design and balance the route from Floodgate City to Ashwing for one player and give the final clear an explicit victory screen. AI companions and online co-op are optional directions to consider after the solo campaign is complete.

For an AI companion playtest, try the Cistern and Stone Guardian with one ally that can follow the player and attack their target. The encounter can run locally with browser-local saves. Check whether splitting the guard and caster creates a useful choice and whether the Guardian's telegraphs stay readable when either party member can draw an attack.

An online prototype could use a private two-player room, an invite link, temporary guest sessions, and preset characters. Each browser would send move, target, and cast commands over a secure WebSocket and render the state sent back by a single server-run encounter. Validate commands and test disconnects, rejoining, retries, and combat timing under latency. Use one dungeon to test the experience before choosing how online progression should work.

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

Regular enemies have a signature attack, such as the Cistern Sentinel's melee strike or the Cistern Hexer's ground mark. Bosses use authored patterns that account for distance and attack sequence. The Stone Guardian uses hammer sweeps and rune marks. Ashwing uses fire breath, tail sweeps, and dives. [Enemy decision loop](../../src/game.ts) · [Stone Guardian patterns](../../src/guardian.ts) · [Ashwing patterns](../../src/dragon.ts)

In the Cistern playtest, check whether moving behind a pillar makes the Hexer reposition and gives the player a chance to fight the Sentinel first. If the two enemies bunch up and pressure the player in the same way, adjust their placement or behavior to give each a distinct role.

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

The development Spell Lab shows the selected character’s class skills above the showcase spells. Mastery and specialization appear when the copied build has unlocked them. They use **Z** and **X** in the Lab so the bank can keep its number keys. Class skills use normal mana and cooldown rules, and showcase spells keep their independent shortcuts. A practice retry restores the encounter and resets Storm Dragon’s fragment counter.

## Camera controls

Three.js renders a 3D world with animated 3D character models loaded from GLB files. The view has a fixed-angle orthographic camera, and ordinary walking takes place on the ground plane. Scroll over the arena or click the **−** and **+** buttons to zoom. The camera frames the room at default zoom and follows the character partway as the player zooms in.

Keep the fixed angle as the baseline for dungeon design. Test whether players can see their character, the relevant exit, and nearby attack telegraphs at default zoom and on smaller desktop windows. Check pillar occlusion in the Cistern before deciding whether the camera needs additional controls.

## Display layout and fullscreen

| Decision | Player experience |
| --- | --- |
| Windowed play is the default | The game uses the browser’s available width and height. The arena takes the space between the heading and the combat HUD. Resizing the window reflows the controls and resizes the arena. |
| Fullscreen is optional | Select **Fullscreen** in the top bar to use the whole display. Settings, Inventory, and other dialogs stay accessible. Select **Exit fullscreen** or use the browser’s fullscreen exit control to return to windowed play. |
| The HUD adapts to the screen | On wide screens the campaign skill bar sits near the bottom center, with health, mana, and level on the left. On narrow screens the character status and skills stack, and top-bar actions wrap. Very short windows can scroll so the arena retains a usable height. |
| The camera adapts without stretching the scene | The same fixed-angle camera and zoom controls apply in both display modes. A wider arena can show more to the sides. Check that the character, nearby threats, and attack telegraphs stay readable on smaller windows. |
| 3D resolution scales independently of the HUD | The world renderer has a budget of 2560 × 1440 pixels, about 3.7 million pixels. A wide or high-DPI display can use a larger arena while the browser keeps HUD text and controls at its normal display resolution. Quick Cast and click-to-move continue to use the on-screen cursor position. |

See the [rendering decisions](../design-docs/rendering-and-vfx.md#viewport-and-render-resolution) for the resolution policy and the [completed display checks](../exec-plans/completed/viewport-and-fullscreen.md) for tested window sizes and fullscreen behavior.

## UX

During combat, players should be able to tell what is about to happen, what they can do, and whether their action worked. Use these checks when reviewing Ruined Floodgate and later dungeons.

| Principle | Floodgate check |
| --- | --- |
| Signs and feedback | Show the Guardian’s sweep before impact. Check that players can tell when a timed Dodge succeeds. |
| Clarity | Keep characters and danger zones visible at default zoom. Use shape as well as color to distinguish sweeps from rune marks. |
| Form follows function | Make usable portals, locked passages, and claimable boss chests recognizable by how they look. |
| Consistency | Reuse cues for windups, hits, and cooldowns across rooms so players can apply what they learned to new encounters. |
| Minimum workload | Keep shortcuts and mana costs visible on skill buttons. Show the next objective when it changes. |
| Error prevention and recovery | Explain when a skill is unavailable or a dungeon is locked. Make it easy to retry after defeat. |
| Flexibility | Offer keyboard shortcuts and clickable actions. Check zoom and legibility in smaller browser windows. |

**Stone Guardian playtest:** The project owner completed the fight UX check and reported that everything was clear. In future passes, ask players what hit them, what they tried to do, and what they would change on the next attempt.

## City Vault

- Every character in the same browser profile and site origin shares one vault. Open it in Floodgate City from the campaign HUD.
- Deposit and withdraw one item at a time. Unequip gear first, or deposit a spare copy. The receiving character follows existing equip and class rules. If strong gear makes early encounters trivial in playtests, consider minimum equip levels.
- **Save & Load** lists characters separately from named checkpoints. **New character** lets you choose Warrior, Mage, or Archer at level 1. Each character earns its own levels, skills, and dungeon clears. At level 15, choose an advanced path from **Specialization** in Floodgate City.
- Choose **Storm Dragon** under **Appearance** to use the dragon model and its [Storm Dragon skill kit](storm-dragon.md). The appearance follows the character through checkpoints and inventory previews. Its underlying class still governs equipment eligibility and progression.
- Transfers move gear between the vault and a character’s backpack. Loading a checkpoint restores campaign progress while keeping the current backpack. Claimed rewards stay claimed.
- Checkpoint exports carry the character’s inventory at export time. The shared vault stays in the browser that owns it. For saves created before characters had IDs, the latest backpack for each class becomes the starting backpack for that class’s checkpoints.
