# Floodgate project status

Floodgate is a playable single-player, isometric action RPG for desktop browsers. Players choose Warrior, Mage, or Archer at character creation, then start in Floodgate City and level up in the Briarfields before fighting the outdoor Stone Guardian. A separate Spell Lab runs in the development build for testing new skills and visual effects.

See [Architecture](ARCHITECTURE.md) for entry points, data contracts, and regression checks.

## Technology and runtime

- **TypeScript and JavaScript** implement gameplay, rendering, and the asset pipeline. **Three.js 0.187** handles the 3D world, camera, raycasting, skeletal animation, lighting, shadows, and effects. **Vite 8** serves the project locally and produces the static browser build. The HUD and menus use HTML and CSS.
- The browser samples input and renders with `requestAnimationFrame`. Gameplay runs at a fixed 60 updates per second. `Game` owns health, movement, cooldowns, AI, damage, and progression. `ArenaView` reads that state to pose characters and draw the scene.
- The world uses a fixed-angle orthographic camera with zoom. The Spell Lab camera follows the character. Mouse rays pick targets and ground points, and navigation routes around rectangular obstacles using visible corners as waypoints. Separate line-of-sight checks stop applicable projectiles and attacks at walls.

[Browser entry point](src/main.ts) · [Game simulation](src/game.ts) · [Arena rendering](src/scene.ts) · [Navigation](src/navigation.ts)

## World, progression, and combat

The campaign includes Floodgate City, the outdoor Briarfields, and Sunken Crucible. The east, west, and north camps teach basic attacks, Dodge, and using cover to choose a target. Clearing the camps awakens the Stone Guardian in the northern clearing. It uses hammer sweeps and marked rune strikes. Defeat the Stone Guardian and use the City Portal to reach Sunken Crucible. Defeat five Cinder Sentries to open the lava bridge and reach Veyr. His defeat awards one item and opens a return portal in the arena.

Right-click open ground to move or an enemy to close into range and keep basic-attacking with any class. Press **A** and left-click to attack-move. The character acquires nearby visible enemies and resumes the route after combat. Quick Cast uses the cursor by default for projectile direction, ground placement, and enemy targeting. Normal Cast is available in Settings and confirms aimed skills with left-click. Space or the Dodge button gives every class a short dash with a brief window of damage immunity. Class skills consume mana, which regenerates during play. Blink uses the character’s facing when the cursor is outside the arena.

| Milestone | What the player gets |
| --- | --- |
| Level 1 | Warrior with Sweeping Strike and Shield Rush, Mage with Arcane Bolt and Frost Field, or Archer with Piercing Shot and Hamstring Shot |
| Level 10 | First clear of the Briarfields camps at ×1 XP |
| Level 12 | Seismic Slam, Blink, or Backstep for Warrior, Mage, or Archer respectively |
| Level 15 | One specialization per class. Warrior chooses Vanguard or Berserker, Mage chooses Frostweaver or Pyromancer, and Archer chooses Marksman or Warden. Each grants its own skill. |

[World and encounters](src/world.ts) · [Terrain and props](src/regions-view.ts) · [Portal effect](src/portal-view.ts) · [Class and skill data](src/progression.ts)

## Models, animation, and equipment visuals

- **Generated character assets.** A Node script builds stylized Three.js meshes and articulated joint hierarchies, adds keyframed clips, and exports binary glTF files with `GLTFExporter`. The generated assets cover a Warrior fallback, playable Mage and Archer, guards, rune casters, the Stone Guardian, and the Furnace Warden. Briar Scouts reuse the guard model with a smaller scale and a material variant. Ashwing has a separate dragon builder with an articulated neck, jaw, wings, legs, and tail.
- **Imported character asset.** The primary Warrior model is the supplied Mixamo FBX character. The importer reads the embedded textures, processes them with ImageMagick, retains the skeleton’s animation bindings, and packages the mesh and clips in `mixamo-warrior.glb`. Horizontal root motion is removed so gameplay controls movement. Attack and cleave clips are retimed so the weapon reaches the target on the damage tick. The importer also builds a short off-hand cast from the idle pose.
- **Animation in the browser.** `GLTFLoader` loads and caches each asset, and `SkeletonUtils.clone` gives each actor its own animated rig. `AnimationMixer` samples named clips according to the actor’s action and elapsed time. Idle and movement loop, while attacks, casting, hits, and deaths use timed poses. Bosses have dedicated windup and release clips driven by encounter timing. The 3D character preview and the live actor share the equipment attachment code.
- **Visible equipment.** Item meshes attach to the weapon socket or hand, chest, and hips. This lets the equipped weapon, armor, and trinket move with the actor. The inventory includes a rotatable model, equipped slots, a backpack, and stat comparisons.

[Character exporter](scripts/build-character-assets.mjs) · [Mixamo importer](scripts/import-warrior.mjs) · [Dragon builder](scripts/dragon-model.mjs) · [GLB loading and animation](src/characters.ts) · [Equipment attachments](src/gear-view.ts)

## Skill effects and the Spell Lab

Campaign audio includes distinct Stone Guardian windups, a Guardian impact, a successful Dodge cue, a passage opening, and a loot claim. [Game assets spec](docs/product-specs/game-assets.md)

Campaign effects include attack arcs, projectiles, hit flashes, rune markers, fire breath, floor hazards, and shader-based Mage effects. The Spell Lab brings a wider skill library into the Training Yard with the existing character, camera, and encounter. It has six tabs with **48 spells and self-buffs** in total. The Lab provides adjustable per-spell cooldowns, a zero-cooldown option, and an encounter reset. It uses a separate practice session from campaign saves.

The **Bank** menu shows the current spell bank and switches between all six. **Lab Tools** groups **Test Loadout**, **Lab Catalog**, **Cooldowns**, and **VFX Editor**.

Open **Lab Tools → Test Loadout** in Spell Lab to search all six banks and select any combination of spells. Each choice shows its icon and effect. Use the toolbar character picker or Test Loadout to switch to Warrior, Mage, Archer, Storm Dragon, or a copy of a saved character’s build. The loadout shows only equipped spells and uses the regular Training Yard tiles for every cast. Click a spell or press its shortcut to prepare it on first use. The first six spells use **T**, **Y**, **U**, **G**, **H**, and **J** in equipped order. For Path Casting, hold the shortcut once the spell is ready and trace a path before releasing, or click the spell and drag on the ground. Use **×** on an equipped card to remove it immediately, or uncheck several spells and apply the changes in the picker. **Spell Banks** opens the full catalog. The Lab URL keeps the character choice and equipped spells across reloads. Swapping characters restarts combat in the current yard and keeps the tested enemy lineup and spells.

The picker has recorded Training Yard previews for Storm Lance, Fire Trail, Dragonfire Circle, and Thousand Blades. Hover their rows with a mouse or use the **Preview** buttons. With reduced motion enabled, previews play on request. Search, character selection, and **Apply loadout** stay visible while the spell list scrolls.

Open **Lab Catalog → Enemies** to rotate a model, check its health, and add it to the yard. Use **Clear yard** to build a lineup or **Restore defaults** to bring back the four practice targets. The lineup supports up to eight selected enemies, including one boss. Bosses fight on Training Yard terrain. **Restart encounter** restores the same lineup at full health.

**Show hitbox** draws the right-click selection capsule in the enemy preview and around living enemies in the yard. The outline includes the current zoom-dependent tolerance. Direct mouse hits on the rendered model also select it, including geometry outside the capsule.

Open **Lab Catalog → Items** to search gear by name, slot, or stat and rotate its 3D model. Compatible gear applies immediately to the test character. Remove items individually or use **Restore starting gear** to recover the preset or copied character’s original equipment. Lineups and gear last for the current Lab session. Campaign saves stay separate.

The working tree based on `5d2600c` passed 29 tests, TypeScript, and the production build with Node 24.19.0. A disposable Chrome profile verified the Veyr and Cinder Sentry lineup across reset, item previews and class restrictions, Tide Ward in combat, restoration of test gear and defaults, unchanged campaign records, and catalog visibility in the production preview.

| Lab tab | What is implemented |
| --- | --- |
| **Combat** | Six combat abilities, including Frost Lance, Cinder Fall, and Nova Beam. The ability definitions specify range, cooldown, shape, damage, and statuses. The simulation resolves hits from line, impact, beam, and area geometry. All six Combat spells use TSL on the shared renderer, with their previous GLSL effects available as fallbacks. The Combat loader prepares all six effect timelines on first opening Combat. |
| **Path Casting** | Fire Trail, Water Surge, and Fault Line adapt the source’s volumetric fire, reflective water, and procedural earth to the yard. Hold 1, 2, or 3 to draw from the mage and release to cast, or click a spell button and drag. Paths are limited by range and obstacles. The endpoint preview shows the impact area. The loader warms both flight and impact on the shared renderer, with the original WebGL effects available if preparation fails. |
| **Cinematic** | Nine authored spell sequences from AbilityCastingThreeJS, adapted to the yard camera, cursor and enemy targeting, and Floodgate rigs. The integration includes the original spell models where applicable and locally adapted creature rigs. The nine sequences use the shared WebGL 2 renderer when selected. WebGPU sessions render Cinematic effects through the previous WebGL path. |
| **Linear Ext** | Seven spell showcases and three stackable self-buffs from LinearAbilityExtThreeJS. All ten effects draw on the shared WebGL 2 renderer. Fire Portal and Verdant Gate also use the shared WebGPU renderer. The other eight use their previous WebGL effects in WebGPU sessions. The spells are visual previews. The three gates and rings stay until recast or cleared. The loader advances all ten timelines offscreen before opening the bank. |
| **Gen 2** | Ten ground-targeted sequences from VFX Playground Gen 2, including Prism Cathedral and Aurora Leviathan. They retain the source models, procedural particles, reactive dummies, and Three.js Shading Language (TSL) materials. Gen 2 and Gen 2 · Vol. 2 share one live renderer over the standard Training Yard tiles. It selects WebGPU when available and falls back to WebGL 2 when the browser cannot supply a WebGPU device. Player and enemy effects can overlap within either bank and with Combat. |
| **Gen 2 · Vol. 2** | Ten additional ground-targeted sequences from VFX Playground 2 Gen 2, including Paper Dragon, Thousand Blades, and Maelstrom Tide. The bank keeps their original TSL materials, procedural geometry, and impact timelines. It uses the Gen 2 renderer and prepares all ten casts offscreen before opening. |

To test all six banks on the same effect renderer, open the development Lab with `?spell-lab&spell-backend=webgl`. Campaign and class-skill rendering still use the main scene when needed.

[Combat ability definitions](src/abilities.ts) · [Combat VFX license](public/licenses/elemental-sandbox.txt) · [Cinematic VFX credits](src/cinematic-vfx/ATTRIBUTION.md) · [Path Casting VFX credits](src/path-casting-vfx/ATTRIBUTION.md) · [Linear Ext VFX credits](src/linear-ext-vfx/ATTRIBUTION.md) · [Gen 2 VFX credits](src/gen2-vfx/ATTRIBUTION.md) · [Gen 2 · Vol. 2 VFX credits](src/gen2-vol2-vfx/ATTRIBUTION.md)

## Frame rate and first-cast performance

Open **Lab Tools → Renderer Benchmark** in the development Spell Lab and run it in the foreground at your usual window size. The separate tab tests both Frost Lance paths, Frost Lance alongside Storm Lance, Frost Lance during a hostile Prism Cathedral, Cinder Fall alone and alongside both lances, Nova Beam and Voltaic Snare alone and over an active crater, Glacial Crown alone and alongside Voltaic Snare, all three Path Casting spells through impact, Fire Portal’s opening sequence, and Verdant Gate’s construction alone and alongside Fire Portal. It reports the rendering backend, drawing-buffer sizes, preparation time, time to submit the first cast frame, and frame intervals during spell playback. Compare the two-lance row with the pre-migration hardware result after moving Storm Lance. [Benchmark notes](docs/exec-plans/completed/renderer-benchmark.md)

On the tested Chrome and Radeon 780M setup, some Gen 2 spells briefly dropped from about **60 FPS to 15 FPS on their first cast**. Repeated casts did not reproduce the drop. That pattern points to one-time work such as shader or pipeline compilation, creating the effect instance, or uploading its resources. The FPS counter reports a half-second average, so a performance trace is needed to identify the exact cost and duration.

Gen 2 draws depth, planar reflections, and distortion before compositing the scene with bloom and color grading. Some spells add further work, such as Orbital Lance’s offscreen volumetric pass. For a slowdown that persists on repeat casts, GPU cost depends on render resolution, overlapping translucent particles, and how much of the screen the effect covers. CPU cost depends on animated actors, particle updates, draw calls, and first-use setup. If repeat casts get faster in a smaller viewport, that is a useful clue that pixel work is contributing. [Gen 2 renderer](src/gen2-vfx/runtime.js) · [Chrome performance profiling](https://developer.chrome.com/docs/devtools/performance/reference) · [WebGL rendering guidance](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices)

| Frame rate | Time per frame |
| --- | ---: |
| 60 FPS | 16.7 ms |
| 120 FPS | 8.3 ms |
| 144 FPS | 6.9 ms |
| 15 FPS | 66.7 ms |

Target **steady 60 FPS during the heaviest encounter** first. Treat 120 or 144 FPS as higher-refresh targets for hardware with enough headroom. Floodgate simulates gameplay at 60 updates per second and renders with `requestAnimationFrame`, so rendering can already exceed 60 FPS when the browser and display allow it. If movement looks stepped at higher refresh rates, render interpolation can smooth positions between simulation ticks. If an empty scene sits at exactly 60 FPS, check the display’s configured refresh rate. [Floodgate frame loop](src/main.ts) · [Browser animation timing](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)

Profile the same spell’s first and second casts in Chrome DevTools. If the trace confirms first-use shader or setup work, try warming the expensive spell resources during loading. If later casts also exceed the frame budget, try lowering the resolution or update frequency of reflections, distortion, and volumetrics before reducing visible spell detail. [Execution plans](docs/exec-plans/index.md)

## Loot, saves, and settings

- The Stone Guardian rolls one reward from its weighted loot table. Each unclaimed reward is stored with its clear, so reloading preserves the roll. Rewards can be claimed and equipped in weapon, armor, and trinket slots.
- Equipment changes Strength, Agility, Intelligence, and Armor. Some items add passive effects, including Counter or bonus direct-hit damage against slowed enemies. The Floodgate Sigil grants the active **Tide Ward** shield.
- **City Vault** shares gear across campaign characters on the same browser origin. In Floodgate City, deposit unequipped items and withdraw them on another character. Save & Load shows each character’s latest progress and the named checkpoints. Loading a checkpoint preserves current item ownership.
- **IndexedDB** stores the Continue autosave, named manual checkpoints, and settings. The player can load, overwrite, import, and export checkpoints. Each new character starts with its own class and progress. Legacy Novice checkpoints load as Warriors with their saved XP and gear. The current snapshot format is version 5 and accepts older supported versions through validation and migration. Saves resume from a room checkpoint.
- Settings include **×1, ×2, ×5, and ×10 XP**. This setting applies to newly earned XP across saves in the current browser. Campaign saves are local to the browser origin.
- **Show FPS counter** is off by default. The preference is saved and shared by the campaign and Spell Lab.

[Item definitions and loot tables](src/items.ts) · [Inventory](src/inventory.ts) · [Save format and storage](src/saves.ts) · [Save and settings UI](src/menu.ts)

## Run locally

```sh
npm install
npm run dev
```

Open the URL printed by Vite. Append `?spell-lab`, `?spell-lab=cinematic`, or `?spell-lab=gen2` to open a specific Lab tab in development. Use `npm run build` to create the production build and `npm run assets:characters` to regenerate the locally generated GLB assets.
