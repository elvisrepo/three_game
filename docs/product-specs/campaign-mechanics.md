# Campaign objective and mechanics

Floodgate is a single-player isometric action RPG for desktop web browsers. The campaign has no storyline. The campaign objective is to defeat Ashwing in Embervault. A campaign-complete screen is planned. Heroic Furnace is an optional challenge. The current [first playable chapter](first-playable-chapter.md) ends with the Stone Guardian reward.

Players kill mobs and bosses to gain XP, level up to unlock skills, equip drops, and clear progressively harder dungeons. Dungeon unlocks use progression and boss clears. A normal run at ×1 XP should earn enough experience to progress without repeated farming. Boss loot gives players a reason to replay and try other classes.

| Mechanic | Campaign design |
| --- | --- |
| Space | Floodgate City is the hub. The Briarfields are the starter combat zone. Dungeon rooms use terrain, enemies, and hazards to make the player choose a route and position. |
| State | Health, cooldowns, XP, class, specialization, inventory, equipment, checkpoint, and dungeon progress. A retry resets the encounter. A clear can open the next route and award loot. |
| Actions | Move, select a target, auto-attack, cast class skills, equip loot, travel through portals, and retry. |
| Player skills | Read telegraphs, dodge, manage distance, prioritize targets, and time attacks and cooldowns. |
| Chance | Bosses roll from weighted loot tables. The same clear keeps its roll when reloaded. Boss loot can be saved for another character. |

## Gameplay

Floodgate is a single-player dungeon campaign with tactical combat. The main route progresses from class promotion to Ashwing, with room for players to choose their class, gear, and approach to each fight. A room should present a readable threat and give players at least two viable responses. Different approaches can emerge from how terrain, enemy behavior, and class skills interact.

The **Cistern** is the second room of Ruined Floodgate, between the Sluice and the Stone Guardian. It contains pillars, a ranged Cistern Hexer, and a melee Cistern Sentinel. A Warrior could use a pillar to break the Hexer's line of sight and draw the Sentinel closer. An Archer could take a wider route for a shot at the Hexer. In playtests, check whether players notice the pillars, make a deliberate choice about which enemy to fight first, and try another approach after a failed attempt.

Give each room a job. In Ruined Floodgate, the Sluice can teach melee windups, the Cistern can test routes and target priorities around pillars, and the Stone Guardian can combine movement and openings to attack. Ashen Pumpworks adds heated lanes and Cinderlings. Embervault brings the campaign to Ashwing. Play the route from a fresh save at ×1 XP and compare Warrior, Mage, and Archer from the same progression milestone before expanding the campaign.

### Single-player scope and future party play

Finish the full campaign as a single-player game before revisiting party play. Design and balance the route from Floodgate City to Ashwing for one player and give the final clear an explicit victory screen. AI companions and online co-op are optional directions to consider after the solo campaign is complete.

For an AI companion playtest, try the Cistern and Stone Guardian with one ally that can follow the player and attack their target. The encounter can run locally with browser-local saves. Check whether splitting the guard and caster creates a useful choice and whether the Guardian's telegraphs stay readable when either party member can draw an attack.

An online prototype could use a private two-player room, an invite link, temporary guest sessions, and preset characters. Each browser would send move, target, and cast commands over a secure WebSocket and render the state sent back by a single server-run encounter. Validate commands and test disconnects, rejoining, retries, and combat timing under latency. Use one dungeon to test the experience before choosing how online progression should work.

If online runs later award lasting XP or gear, decide who owns each character and where clears, loot claims, and vault transfers live. A durable player identity allows recovery and cross-device play. Server-owned records would let both players keep their own rewards and prevent a retry or reconnect from paying out the same clear twice. The [current architecture](../../ARCHITECTURE.md#structural-decisions-and-ownership) uses browser-local campaign saves.

## Game controls

| Input | Campaign action |
| --- | --- |
| Left click | Move to a point, interact with a landmark, or place a skill when aiming. |
| Right click | Select an enemy for auto-attacks. Click open ground to move. |
| `Q` / `E` | Use the two starting class skills. Ground-targeted skills ask for a placement click. |
| `3` / `4` / `F` | Use the mastery skill, specialization skill, or equipped active trinket when available. |
| `Esc` / `I` / `R` | Cancel aiming, open Inventory, or return to spawn and retry as appropriate. |

The HUD exposes buttons for the same combat actions. The current bindings assume a mouse or trackpad and keyboard. In playtests, check that players discover right-click targeting and can tell when their next left click will place a skill.

## Camera controls

The campaign uses a fixed-angle orthographic camera. Scroll over the arena or click the **−** and **+** buttons to zoom. The camera frames the room at default zoom and follows the character partway as the player zooms in. The arena view supports zoom as its player-controlled camera action.

Keep the fixed angle as the baseline for dungeon design. Test whether players can see their character, the relevant exit, and nearby attack telegraphs at default zoom and on smaller desktop windows. Check pillar occlusion in the Cistern before deciding whether the camera needs additional controls.

## City Vault

- Every character in the same browser profile and site origin shares one vault. Open it in Floodgate City from the campaign HUD.
- Deposit and withdraw one item at a time. Unequip gear first, or deposit a spare copy. The receiving character follows existing equip and class rules. If strong gear makes early encounters trivial in playtests, consider minimum equip levels.
- **Save & Load** lists characters separately from named checkpoints. **New character** starts a fresh Novice. Each character earns its own levels, skills, and dungeon clears.
- Transfers move gear between the vault and a character’s backpack. Loading a checkpoint restores campaign progress while keeping the current backpack. Claimed rewards stay claimed.
- Checkpoint exports carry the character’s inventory at export time. The shared vault stays in the browser that owns it. For saves created before characters had IDs, the latest backpack for each class becomes the starting backpack for that class’s checkpoints.
