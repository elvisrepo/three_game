# First playable chapter

## Player promise

In a short single-player browser session, a new player can learn combat as a Novice, earn a class promotion, clear a dungeon, and keep the reward for their next session. The [original milestone plan](../../plan.md#first-playable-chapter) records the starting scope and the initial 20–30 minute target. Current timing should be measured with a fresh save at the standard XP rate.

## Player journey

| Stage | Intended experience | Acceptance example |
| --- | --- | --- |
| Floodgate City | Find the trainer and the road to the Briarfields. Learn how to move, target, and use the first skills. | A fresh game starts safely in the city and the field is reachable without a promotion. |
| Briarfields | Learn to recognize melee windups and ranged threats while earning XP. | A standard-rate starter route supplies enough XP to reach level 10. |
| Class promotion | Choose a class with a distinct way to fight. Use a checkpoint to try another class later. | At level 10, save a Novice checkpoint. Promote to one class, save that branch, then load the Novice and choose another. |
| Ruined Floodgate | Enter through the city portal, clear the approach rooms, and learn to dodge the Stone Guardian’s telegraphs. | The portal explains a missing requirement. After entry, clearing each room opens the next passage. Defeating the boss awards one roll. |
| Loot and return | Claim the reward, understand its stats, equip it where eligible, and return to the city or replay. | A boss drop keeps its rolled identity after reloading. An equipped item appears in the character preview and affects the displayed stats. |
| Resume later | Return to a saved checkpoint with the same character progression and gear. | Refresh the browser and resume. The class, XP, equipped gear, and unclaimed rewards survive. |

## Scope

This spec covers the first campaign loop through the Stone Guardian. Later dungeons, higher-level specializations, and the developer Spell Lab are described in the [project status](../../PROJECT-STATUS.md). Use [Architecture’s regression and browser checks](../../ARCHITECTURE.md#do-not-regress) for the implementation evidence behind this journey.
