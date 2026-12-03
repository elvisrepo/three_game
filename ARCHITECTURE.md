# Floodgate architecture

Use this map before changing an entry point, stored record, or player flow. Follow the linked owners and verification IDs. The [project status](PROJECT-STATUS.md) describes playable features and performance findings. The [design decisions](docs/design-docs/index.md) explain the rationale. The [product specs](docs/product-specs/index.md) capture player intent, and the [execution plans](docs/exec-plans/index.md) track changes in progress.

## Structural decisions and ownership

| Decision | Current contract |
| --- | --- |
| Browser-first single-player | The browser owns the simulation and serves as the player’s save boundary. The repository ships one static app. Multiplayer, accounts, and cloud saves would change who owns game state and need a human decision. |
| Simulation and presentation | `Game` and its domain modules own combat, navigation, progression, and loot. The DOM and Three.js read that state. In the Lab, authored spell timelines call back into `Game.hitCinematicTarget` at scripted hit beats. |
| Vault and checkpoint ownership | A durable browser-local character owns its backpack. Checkpoints restore progress using current ownership and claim receipts. The City Vault is shared by all local characters. Transfers update both sides in one IndexedDB transaction. |
| Practice and campaign | The development-only Spell Lab starts its own yard encounter. It shares display preferences with the campaign and skips the campaign Continue record. The campaign uses its class kit and progression rules. |
| Renderer selection | Campaign, Combat, Cinematic, Linear Ext, and Path Casting use the main WebGL renderer. Both Gen 2 banks try Core WebGPU, then Compatibility WebGPU when no Core adapter is returned, and can use the Three.js WebGL 2 backend. The authored shaders and models are shared across Gen 2 backends. |

The human project owner decides changes to these boundaries and any business trade-offs they imply. The agent can trace impacts, propose options, and implement an agreed decision. Treat this table as the current contract and record an approved change here with its rationale and checks.

## Browser routes and assets

| Entry | Handler or owner | Access gate | Verification |
| --- | --- | --- | --- |
| `GET /` | [index.html](index.html) loads [main.ts](src/main.ts), which starts the campaign at Continue or a fresh city spawn | Public page | B1, B2 |
| `GET /?spell-lab`, `/?spell-lab=combat` | `main.ts` selects the Combat tab. Empty and unrecognized Lab values start on Combat. `ArenaView` prepares the Combat effects before revealing the yard. | Public page, Lab selection requires `import.meta.env.DEV` | G6, B1, B5 |
| `GET /?spell-lab=path-casting` | `main.ts` selects Path Casting and loads the [Path Casting runtime](src/path-casting-vfx/runtime.js) through `ArenaView` | Development only | G6, B5 |
| `GET /?spell-lab=cinematic` | `main.ts` selects Cinematic and calls [scene.ts](src/scene.ts) to load the Cinematic runtime | Development only | G6, B5 |
| `GET /?spell-lab=linear-ext` | `main.ts` selects Linear Ext and calls [scene.ts](src/scene.ts) to load the [Linear Ext runtime](src/linear-ext-vfx/runtime.js) | Development only | G6, B5 |
| `GET /?spell-lab=gen2` | `main.ts` selects Gen 2 and calls [scene.ts](src/scene.ts) to load the [Gen 2 runtime](src/gen2-vfx/runtime.js) | Development only. Browser graphics support is checked during renderer startup. | G6, B5 |
| `GET /?spell-lab=gen2-vol2` | `main.ts` selects Gen 2 · Vol. 2 and calls `scene.ts` to load the shared [Gen 2 runtime](src/gen2-vfx/runtime.js) with the [Volume 2 effects](src/gen2-vol2-vfx/suite.js) | Development only. Browser graphics support is checked during renderer startup. | G6, B5 |
| Static JS, CSS, models, textures and attribution | Vite resolves source imports during development and emits the production assets. [characters.ts](src/characters.ts) loads campaign GLBs from `BASE_URL + models/`. The Lab runtimes resolve their own imported assets. | Public static resources wherever served | B1, B4, B5 |

The application has one HTML entry and zero server API endpoints, auth tiers, middleware, or app-owned response headers. Zone changes are in-memory gameplay transitions. MIME types, caching, and deployment headers belong to the static host. Check origin changes explicitly because IndexedDB saves are scoped to scheme, host, and port. File import and export use browser file APIs. WebGPU detection happens in the browser and requires a secure context where the API is exposed.

## Runtime pipeline

1. Vite serves the HTML and module graph. `main.ts` selects campaign or Lab using the build flag and query string.
2. [menu.ts](src/menu.ts) opens IndexedDB, reads settings, and validates any campaign Continue record through [saves.ts](src/saves.ts). Campaign restore enters the saved zone at its checkpoint. Lab starts a fresh yard encounter.
3. DOM and canvas input enter `main.ts`. It routes by mode, pointer button or shortcut, target, and dialog state. Three.js picks world positions and visible actors. Domain handlers enforce their own state, range, progression, and cooldown gates.
4. The frame loop advances `Game.step` at a fixed 60 Hz. Save, settings, inventory, vault, portal, and Lab cooldown dialogs pause simulation. The render loop continues while those dialogs are open.
5. The HUD and menus read the current state. In the campaign, the Continue writer saves both the latest character and the Continue record when its progress key changes. Manual save and settings writes use independent IndexedDB transactions.
6. `ArenaView` maps simulation state to actors, animations, camera, and effects. Each Gen 2 bank uses its own canvas for rendering while the original canvas retains input and picking. The shared showcase loading screen pauses gameplay and covers the arena until the first ready frame. Combat runs all six effect timelines through the main WebGL renderer with an isolated ability book, then hides the effects before revealing the live encounter. Cinematic reports model loading and cast preparation progress. It runs all nine casts offscreen against practice targets with the main WebGL renderer, then discards the practice state. Linear Ext prepares its seven spells and three self-buffs offscreen using the yard and mage, then clears the preview effects. Path Casting warms each spell’s travel and impact on the main renderer before drawing is available. Gen 2 prepares all ten cast timelines on its detached canvas on WebGL 2. Gen 2 · Vol. 2 warms all ten casts on either backend. The FPS counter samples render cadence, and landmark labels update against the current camera.

## Flow and handler map

| Flow | UI entry → handler | Domain gates and downstream owner | Verification |
| --- | --- | --- | --- |
| Move, aim, target, zoom, retry | Canvas click and wheel, right-button press or context-menu event over the viewport, zoom buttons, `R` → `main.ts`, `ArenaView.pick/zoom`, `Game.move/select/returnToSpawn` | Left-click moves in the campaign and Lab. A campaign skill waiting for a ground target uses the next left-click to aim. Campaign right-click can also move, and right-clicking a foe targets it. When the browser sends both events for a right-click, the game handles it once. Aimed clicks resolve against walkable terrain and line of sight. Retry behavior follows the current room and phase. | G3, G7, B4 |
| Campaign Dodge | Dodge button or Space → `main.ts` → `Game.dodge` | The simulation clips a directed dash to walkable ground, interrupts the action, and avoids damage only during the dash. Dodge has its own cooldown. | G10, B7 |
| Campaign skills and auto-attacks | Skill buttons, `Q`, `E`, `3`, `4`, `F`, selected enemy → `Game` skill and attack methods | Class kit, phase, unlocks, cooldowns, and skill-specific targeting govern casts. Successful class skills also spend mana. `Escape` cancels active click aiming. [progression.ts](src/progression.ts), [mage.ts](src/mage.ts), and [archery.ts](src/archery.ts) define class behavior. | G5, G9, B4, B7 |
| Trainer and level progression | Trainer landmark → `Game.approach` → promotion or specialization controls | The trainer opens on approach. Promotion requires a level-eligible Novice in the city. Specialization checks class and unlock level. XP and available kits come from `progression.ts`. | G2 |
| World travel, dungeon entrances and exits | Landmark buttons and city portal → `Game.approach`, [portal-menu.ts](src/portal-menu.ts), `Game.travelThroughPortal` | [world.ts](src/world.ts) owns all zone IDs and landmarks. Main routes are city ↔ field, Training Yard, and portal destinations `sluice`, `intake`, `heroic`, and `emberhall`. Passages `sluice → cistern → guardian`, `intake → furnace`, and `emberhall → roost` require a room clear. Portal travel rechecks level, promotion, and relevant prior clears or specialization. | G1, G7, B4 |
| Encounters, boss rewards, equipment | Fixed-step combat → enemy defeat → chest or [inventory.ts](src/inventory.ts) → `Game.claimLoot/equip/unequip` | A boss clear creates one reward keyed to the overall clear number. Claims move it into owned item counts. Equip checks ownership, slot, and class. [items.ts](src/items.ts) owns item IDs, stat effects, and loot tables. | G3, G4, B4 |
| Inventory preview | `I` and Inventory button → `createInventory` → [character-preview.ts](src/character-preview.ts) | [characters.ts](src/characters.ts) loads, clones, and samples the GLB rig. [gear-view.ts](src/gear-view.ts) attaches visuals to the same sockets used in the world. | B4 |
| Continue, named saves, and JSON | Startup and Save & Load → `createMenu` → `openSaves`, `readSnapshot`, `Game.restore` | Continue writes are campaign-only. Overwrite requires confirmation and compares the displayed update timestamp in a transaction. Import checks file size, parses JSON, validates the snapshot, and creates a new slot. Export writes a JSON file. | G2–G4, B2 |
| City Vault and characters | City Vault and Save & Load → `createVault` and `createMenu` → `openSaves` | The City Vault is campaign-only and city-only. Transfers recheck available copies in storage, protect equipped copies, and commit both inventories with the current character. New characters start as Novices with independent progress and gear. | B6 |
| Settings | Settings → XP select or FPS toggle → `openSaves.updateSettings` | IndexedDB merges the changed field into the existing record in one transaction. Lab exposes the FPS preference. XP rate applies to newly earned XP. | B3 |
| Drawn spells | Hold and release 1–3 or arm the spell button and drag → `main.ts` → [path-casting.ts](src/path-casting.ts) and `Game.useDrawnSpell` | The preview and cast use the same range and obstacle checks. Short or canceled paths spend no cooldown. Each authored endpoint impact applies damage once through `AbilityBook`. | G6, B5 |
| Lab tabs, spells, and cooldowns | Query or tab, spell button or number key, Cooldowns dialog → `createSpellLab` and `Game.useAbility` → [AbilityBook](src/abilities.ts) | Mode, bank readiness, cooldown, and targeting gate the cast. Combat uses `AbilityBook` for hits. Cinematic and both Gen 2 banks use their renderer timelines for practice hits. Gen 2 replaces the active shot on a new cast. Linear Ext previews the authored visuals, keeps standing structures until recast, and lets active self-buffs stack or toggle off. Switching into or out of either Gen 2 bank, Linear Ext, or Path Casting cancels live lab casts. | G6, B1, B5 |

## Data model and rules

| Data | Authority and stored shape | Rules |
| --- | --- | --- |
| Regions, progression, items, abilities | TypeScript catalogs in `world.ts`, `progression.ts`, `items.ts`, and `abilities.ts` | Persisted IDs identify content across versions. A renamed or retired ID needs migration where older saves can contain it. |
| Live encounter | `Game` and `AbilityBook` in browser memory | A room entry reconstructs the encounter. Positions, paths, current HP and mana, live casts, and cooldowns are transient. |
| Continue and named checkpoints | IndexedDB database `floodgate`, database version 2, object store `saves`, key path `id`. The `continue` record stores a snapshot. A manual record adds `manual-…` ID, label, and update time. | Snapshot version 5 stores zone, XP, class, specialization, field defeats, room clear state, per-dungeon clear counts, inventory, equipment, and unclaimed loot. The reader supports versions 1–5 and migrates accepted data to version 5. The optional version 5 character ID and loot ID extensions are backward compatible. The database upgrade groups legacy checkpoints by class because they lack character IDs. Continue supplies that class’s current backpack. Other classes use their newest named checkpoint. Restore starts at the room spawn. |
| Character and vault | A `character-…` record holds the latest snapshot and collected reward IDs. The `vault` record holds shared item counts. | On restore, current ownership supersedes checkpoint inventory, and collected rewards are removed. A character may withdraw gear for any class. Existing equip rules apply. |
| Inventory and equipment | Item counts keyed by item ID, plus one item ID for each equipped weapon, armor, and trinket slot | Counts must be positive integers. Equipped IDs must be owned, fit the slot, and be allowed for the class. |
| Unclaimed reward | `{ clear, item, dungeon }` inside the snapshot | Each reward has a unique ID. Earlier saves use the clear number within their character. Reload preserves the rolled item. Claim consumes the unclaimed entry and increments the owned count. |
| Preferences | `settings` record with `xpRate` and `showFps` | XP rate accepts 1, 2, 5, or 10. Older records without the FPS field default to off and retain their XP rate. |
| Export format | Local JSON object `{ label, snapshot }` | The import limit is 50,000 bytes. The snapshot reader checks item and zone IDs, progression consistency, equipment and reward validity before a manual slot is written. |

## Do not regress

Run `npm test` with Node 24. The IDs below are in the [automated regression suite](tests/architecture.test.mjs).

| Check | Invariant |
| --- | --- |
| G1 | A dungeon lock remains enforced at the travel handler even if the portal UI is bypassed. Room exit gates depend on an actual clear. |
| G2 | A level-eligible Novice checkpoint can be restored before each promotion. Promotion requires the trainer and leaves the source checkpoint reusable. |
| G3 | The same boss clear keeps its original roll after a reload. The reward can be claimed once from that restored state. |
| G4 | Earlier accepted snapshots migrate, with a deterministic legacy reward. Unsupported versions, incompatible equipment, and duplicate reward IDs are rejected. |
| G5 | Arcane Bolt fires on the facing vector without an enemy selection and respects its cooldown. |
| G6 | Cinematic, both Gen 2 banks, Linear Ext, and Path Casting abilities are Lab-only. Zero cooldown can recast a Lab spell and retains only one live cast for that ID. Linear Ext ground casts resolve at the cursor, while self-buffs resolve at the caster without changing facing. Path Casting rejects short paths, clips overlong or obstructed routes, and applies damage once at impact. Reset clears live casts and preserves the configured cooldown. |
| G7 | Movement can detour around a wall while a direct shot through it is still blocked. |
| G8 | Current character ownership takes precedence over old checkpoint gear. Claimed loot stays claimed and an in-flight claim is reflected once. |
| G9 | Accepted class casts spend mana once. Targeting failures and insufficient mana never spend it. Mana regenerates and resets at room entry. |
| G10 | Dodge stops at obstacles, interrupts the current action, and avoids damage during movement. Retry restores Dodge readiness. |

## Browser verification

Use a disposable browser profile for storage tests. These checks exercise browser behaviors outside the automated simulation suite.

| Check | How to verify |
| --- | --- |
| B1 · Build and entry points | Run `npm run dev` and open each Lab URL above. Run `npm run build` and `npm run preview`. Open the same URLs in preview and verify the campaign boots with no Lab tab. |
| B2 · Checkpoint lifecycle | Save a level 10 Novice, promote, save a second slot, reload the Novice, and promote differently. Overwrite one slot and check the other remains available. Export and reimport a slot, then reload the page and check Continue. |
| B3 · Settings and isolation | Set XP to ×5, enable FPS, and reload. Open the Lab on the same origin, turn FPS off, reset the encounter, and return to campaign. Check the XP rate and Continue checkpoint are intact. |
| B4 · Campaign presentation | Left-click to move from the city spawn and around a blocker. Right-click an enemy to target it. Check that right-clicks on the game page suppress the browser menu and that form fields retain it. Verify an aimed skill consumes the next left-click. Clear a room and travel. Equip a reward and check its attachment in both the animated preview and world. Check that boss damage aligns with the visible windup and release. |
| B5 · Lab rendering | In Combat Lab, right-click a living foe between its limbs and confirm it becomes the auto-attack target. Cast from each bank and switch across Gen 2 during a cast. Check for stale effects and stuck input. Test both Gen 2 banks with WebGPU available and with WebGPU disabled. Confirm the ready message names the active backend and each spell renders and hits on both. For Combat, Cinematic, Linear Ext, and Gen 2, confirm the loading screen hides the arena, blocks input until the first ready frame, and focuses the selected bank on reveal. Check Combat six-cast preparation progress on direct entry and the first switch into Combat. Cast each Combat spell after reveal and verify that returning to a prepared Combat tab skips loading. Check Cinematic model and nine-cast preparation progress, Linear Ext ten-cast preparation progress, Gen 2 ten-cast preparation progress on WebGL 2, and Gen 2 · Vol. 2 ten-cast preparation progress on both backends. Switch between the two Gen 2 banks during an effect and confirm only the selected canvas is visible. In Path Casting, draw and cancel a curve with Escape, then cast Fire Trail, Water Surge, and Fault Line and confirm each effect hits at its previewed endpoint. Check click-to-move, mouse drag casting, and an instant Combat cast after switching back. In Linear Ext, confirm that two distinct boosts can stay active, toggling one leaves the other active, and switching tabs clears the standing effects. Check that the first idle view opens without warm-up effects, damage, or spent cooldowns, and that Back to Combat and Retry work during a slow or failed load. For first-cast hitch diagnosis, follow the [project performance notes](PROJECT-STATUS.md#frame-rate-and-first-cast-performance). |
| B6 · City Vault | In a disposable browser profile, deposit an unequipped drop in Floodgate City. Verify that an equipped copy is protected. Create or switch to another character, withdraw the drop, and equip it where eligible. Reload, retry, and load a checkpoint from before the transfer. Check item counts and that a previously collected reward stays collected. Attempt two transfers of the last copy and verify only one succeeds. Open Spell Lab and leave the city in the campaign to check vault visibility. |
| B7 · Dodge and mana | In the campaign, press Space with the pointer over the arena and click Dodge with the pointer over the button. Check movement, the cooldown, and the resource display. Cancel an aimed cast, then cast successfully and confirm mana decreases and regenerates. Open a modal and verify Space leaves the character in place. Retry to restore mana and Dodge. Open the Lab and check that its spell bar keeps its usual cast and cooldown behavior. |
