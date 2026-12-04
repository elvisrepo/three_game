# Briarfields outdoor campaign

Baseline `54eb9c7` plus the Briarfields introduction and replay changes already present in the working tree. The owner chose a single outdoor combat zone and kept the City Portal for future destinations.

| Acceptance check | Verification |
| --- | --- |
| The Briarfields teaches basic attacks, Dodge, and choosing a covered or open approach. The Stone Guardian awakens after the camps and fights in the same zone. | G2 and G12 passed. A fresh ×1 XP Mage cleared the three camps and beat the outdoor Guardian with scripted input in Chrome 156. The character reached level 12 at 780 XP. |
| The Guardian drops one item per victory, which can be claimed from the chest or Inventory. | G3 passed, including reload and repeat claim checks. Chrome verified the chest interaction and that the gear was still owned after reload. |
| Floodgate City and its portal remain available. Retired dungeons and the Crucible have no playable entry. Existing saves retain their progress and loot. | G1 and G4 passed for legacy saves and rewards. Chrome opened the portal with an empty destination list and loaded a former Guardian checkpoint through the old Crucible URL into Floodgate City with its XP and gear. |
| Current campaign and Lab builds still validate. | Node 24.19.0 passed all 25 regression tests, TypeScript, and the production build. Chrome verified the development Spell Lab opens with its existing practice targets and Test Loadout. |

First-time player pacing through the outdoor Guardian still needs a human playtest.
