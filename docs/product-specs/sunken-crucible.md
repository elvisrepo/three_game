# Sunken Crucible

The Sunken Crucible is a flooded underground forge. Its dungeon encounters teach players to use terrain to avoid attacks, then to move when the same terrain becomes dangerous.

## Campaign placement

The Sunken Crucible is the first campaign dungeon and **Veyr, the Crucible Mage** is its boss. Defeat the Stone Guardian in the Briarfields, return to Floodgate City, and select **Sunken Crucible** at the City Portal. A fresh character reaches level 12 after the Guardian at standard XP. [First playable chapter](first-playable-chapter.md)

## Dungeon route

The portal brings the active character, including equipped gear and unlocked skills. Reloading or retrying an unfinished run starts at the entrance. The entrance exit is available during a run. A completed encounter stays cleared when reloaded, and the character resumes near the boss reward and return portal.

The dungeon is a continuous 50-unit route from the entry hall to the forge arena. Five Cinder Sentries guard the entrance. Their original rigged models have broad bat wings, hooked horns, clawed hands and feet, red waistcloth, and ember-tipped tails. Their wings fold as they move and spread as they wind up a claw strike.

Defeat all five sentries to raise the iron portcullis. The entrance uses staggered stone slabs, bronze floor guides, and two glowing grated braziers that double as cover. The bridge crosses a lava channel with drifting crust, rising embers, and layered basalt banks. Its rail lights and deck seams mark the route. The rails keep movement on the bridge, and the fixed-angle camera follows the player through the longer space. Entering Veyr’s arena restores health and mana once. Retrying restarts the entrance fight.

The boss platform is 34 by 26 world units, with open side lanes and three rune-capped piers for cover. Staggered basalt slabs, bronze inlays, and flush drainage grates lead from the bridge to three working forge mouths. Dark water runs between the outer walls and the basalt banks. Veyr’s silhouette combines wide swept horns, an angular red face, and layered bronze armor. A glowing chest sigil and cracks mark the center of his sculpted torso. Dark cloth, chains, and fitted greaves define his lower silhouette. His casting poses and changing glow help players read each attack from the fixed camera. Zoom out farther in the Crucible to inspect the full chamber.

| Beat | Player decision |
| --- | --- |
| Crucible Beam | Veyr locks a straight lane for 1.38 seconds. Its bright rails mark the full hit area. The furnace beam deals 36 base damage and ends at the first obstruction. Step out of the lane or take cover behind a pier. |
| Burning Seal | Veyr marks the nearest pier with a rune circle and erupts after 1.24 seconds for 30 base damage. The circle burns through 2.75 seconds of recovery and deals 11 per tick, for up to 74 total. Leave the circle when the rune appears. |
| Recovery | Veyr lowers his hands. Use the opening to reposition, close the gap, or fire from a clear angle. |

Open **Veyr’s attacks** to pause the encounter and review damage, timing, and ways to avoid each attack.

## Victory and rewards

Defeating Veyr opens a **Portal to Floodgate City** in his arena. Click it to return. The victory adds one item to Veyr’s chest and to the unclaimed rewards list in Inventory. You can use the portal first and claim the item later from Inventory.

The current loot pool uses Cinder Prism, Heat Sink, Stokesmith Plate, and Emberglass Focus. Archer weapon rolls use Emberwood Bow. The item is rolled once per clear and saved until claimed. Older checkpoints that already recorded Veyr’s defeat receive a single saved reward when loaded.

The working tree based on `e955a9e` passed all 27 regression tests, TypeScript, and the production build. A disposable Chrome 156 profile verified the City Portal unlock, bridge gate, Veyr’s defeat, chest claim after a reload, and travel by clicking the arena portal. Reloading the same old cleared checkpoint after claiming its reward kept the owned item count and showed an empty reward list.

## Later dungeon work

The covered and exposed approaches discussed for the Spillway and Splitworks are options for a later level-design pass. Use the entrance, bridge, and Veyr playtest to decide where they would fit in the route.
