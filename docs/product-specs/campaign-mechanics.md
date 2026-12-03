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

Give each room a job. In Ruined Floodgate, the Sluice can teach melee windups, the Cistern can test routes and target priorities around pillars, and the Stone Guardian can combine movement and openings to attack. Ashen Pumpworks adds heated lanes and Cinderlings. Embervault brings the campaign to Ashwing. Play the route from a fresh save at ×1 XP and compare Warrior, Mage, and Archer from the same progression milestone before expanding the campaign.

## City Vault

- Every character in the same browser profile and site origin shares one vault. Open it in Floodgate City from the campaign HUD.
- Deposit and withdraw one item at a time. Unequip gear first, or deposit a spare copy. The receiving character follows existing equip and class rules. If strong gear makes early encounters trivial in playtests, consider minimum equip levels.
- **Save & Load** lists characters separately from named checkpoints. **New character** starts a fresh Novice. Each character earns its own levels, skills, and dungeon clears.
- Transfers move gear between the vault and a character’s backpack. Loading a checkpoint restores campaign progress while keeping the current backpack. Claimed rewards stay claimed.
- Checkpoint exports carry the character’s inventory at export time. The shared vault stays in the browser that owns it. For saves created before characters had IDs, the latest backpack for each class becomes the starting backpack for that class’s checkpoints.
