# Browser Action RPG Plan

## First playable chapter

Build a 20–30 minute single-player chapter for desktop browsers. The player starts as a novice in the main city, reaches level 10 in the surrounding countryside, chooses a class, clears a dungeon, and equips a random boss drop. The chapter ends when the player can reload the browser and continue with that character and gear.

| Stage | Player experience |
| --- | --- |
| Main city | Start with a basic attack and a novice skill. Find the class trainer, respawn point, and road to the starter zone. |
| Starter zone | Fight a pack creature, a ranged enemy, and a heavy enemy with a visible windup. Tune the route and its local objective so a normal clear reaches level 10. |
| Class promotion | Choose Warrior or Mage. The Warrior cleaves groups and closes gaps. The Mage fights from range and controls space with a frost field. Give each class one skill at promotion and a second at the next level, before the boss. |
| Floodgate dungeon | Clear two or three encounter rooms before fighting a stone guardian. Its sweeping attack and marked ground strikes build on patterns introduced earlier. |
| Boss reward | Receive one random item from the dungeon's loot table. Equip it, see what changed, and return to the city or replay the dungeon. |

Start with an angled, zoomable camera, right-click movement and targeting, and keyboard ability shortcuts. Evaluate these controls in the first combat room before designing the maps around them.

## Milestones

### 1. Greybox combat

- Build one room with a novice, two enemy types, a basic attack, a melee skill, and a ground-targeted skill. Use two skills to test targeting in this prototype and tune the novice's starting kit for the chapter afterward.
- Implement movement, pathing around obstacles, attack range, cooldowns, health, enemy aggro, telegraphs, death, and respawn. Show target health and skill cooldowns in a minimal HUD.
- Playtest whether a new player can move, target, cast, and dodge a clearly signaled attack at the intended camera angle.

### 2. Validate the art pipeline

- Set the chapter's visual direction with one finished room, one animated player, and one animated enemy. Start with stylized low-poly fantasy, distinct silhouettes, and an environment palette that keeps gameplay markers visible.
- Use Blender to make or adapt original or licensed assets. Validate scale, orientation, skeletons, named clips, and weapon attachment points in the browser before building the rest of the cast. Export models and skeletal animations as `.glb` and load them with Three.js.
- Share a humanoid rig across the novice, classes, and compatible enemies. Cover idle, movement, hit reactions, and death, with distinct attack and cast clips. Give the guardian a dedicated rig and bespoke windup, attack, recovery, and death animations.
- Build reusable ground markers, weapon trails, projectiles, impacts, aura effects, and sound cues. Align the moment of impact in the visuals with the hit timing in the simulation.
- Check loading and frame rate during a room fight with several enemies, animations, and overlapping effects. Use those results to set budgets for geometry, textures, lighting, and effects.

### 3. Connect the world and progression

- Greybox the city, starter zone, and dungeon before replacing their terrain and props. Check navigation, sightlines, camera occlusion, and encounter spacing. Build reusable terrain and prop kits for paths, stone walls, ramps, stairs, gates, and dungeon rooms.
- Implement XP, level-ups, class selection at level 10, and skill unlocks. Make promotion visible in the character, skill bar, and trainer interaction.
- Implement dungeon entry, encounter rooms, guardian mechanics, death and retry, and the route back to the city. Play through the chapter with both classes to check that every encounter works at melee and ranged distances.

### 4. Complete loot, equipment, and persistence

- Ship a small item pool with weapon, armor, and trinket slots. Include items with Strength, Agility, and Intelligence bonuses and a trinket that grants an active skill. Show equipped stat totals and item effects in the inventory. Route passive auras through the same effect system as class abilities when the chapter needs an aura item.
- Roll one reward from the dungeon's weighted loot table per successful clear. Commit the reward and its claim state together so reloading cannot award a second item for the same clear. A fresh run can earn a new reward.
- Store versioned saves in IndexedDB. Save class, level and XP, learned skills, inventory, equipped items, chapter progress, and last checkpoint. Autosave after meaningful changes and provide JSON export and validated import. Resume at a checkpoint with saved progression and gear.
- Playtest both class paths from a clean save. Check death and retry, boss reward rolls, stat changes when swapping gear, refresh after receiving a reward, save export and import, and dungeon replay.

## Technical approach

- **Simulation** owns movement, combat timing, AI, XP, equipment, and loot in TypeScript. It advances independently of the Three.js render loop. Inputs express player actions such as move, target, and cast.
- **Presentation** uses Three.js for the world, camera, character animation, VFX, and sound cues, plus browser UI for health, skills, inventory, class selection, and saves. Presentation responds to simulation state and events.
- **Content definitions** give stable IDs to classes, skills, enemies, items, loot tables, and maps. Configure common values such as range, cooldown, stat scaling, and drop weights in data. Implement the guardian's scripted behavior in code. Item-granted skills use the same targeting, cooldown, and effect rules as class skills.
- **Persistence** stores versioned gameplay data and stable content IDs. Add migrations when the save structure changes so characters created in earlier builds can still load.

## After the first chapter

Use playtest results to decide whether to add the Archer, another dungeon, and higher-level class promotions. Class upgrades should open up new playstyles. Each dungeon should introduce encounter patterns and gear worth coming back for.

Keep multiplayer optional. If we pursue it, start with two-player dungeon co-op. Run the shared simulation on a server that owns combat results, rewards, and online saves. Plan a separate milestone for client synchronization, latency, disconnects, and rejoining a run.
