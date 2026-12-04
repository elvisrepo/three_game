# Storm Dragon

The first Storm Dragon kit introduces the Star Fragments passive from the start and four active class skills. The current Storm Dragon appearance selects this kit in the campaign and Sunken Crucible. The character's underlying promotion still governs campaign progression and equipment eligibility.

| Slot | Job | Skill |
| --- | --- | --- |
| Q | Sustained damage | **Astral Torrent** anchors the dragon in place and channels a beam toward the cursor. Fragments increase its damage and reach. |
| W | Repositioning | **Celestial Flight** lifts the dragon and carries it toward the cursor along a clear route. Fragments increase its maximum travel distance. |
| E | Group control | **Gravity Well** creates a damaging circle that gradually pulls regular enemies toward its center. Fragments increase its diameter. |
| R | Ultimate | **Falling Star** drops a large star that damages and stuns enemies in the impact area. Fragments increase the impact diameter and damage. It has the longest cooldown of the four skills. |

Astral Torrent, Gravity Well, and Falling Star award one fragment for each enemy they damage, once per enemy per cast. Flight is a movement skill. Casts use the fragment total at the moment of casting. The HUD shows the running total. The total carries through rooms of the same dungeon and resets when entering a different dungeon or starting a fresh run from a checkpoint. Basic attacks, universal Dodge, and item skills are separate from the class hotbar.

The initial tuning uses diminishing returns for fragment bonuses. Dungeon cover blocks the beam and limits flight, and bosses take well damage while holding their position. Falling Star interrupts enemies hit and stuns bosses for a shorter time.

| Skill | Mana | Cooldown | At zero fragments |
| --- | ---: | ---: | --- |
| Astral Torrent | 18 | 5.5 s | 8 base damage per pulse, 8.5-unit beam |
| Celestial Flight | 16 | 9 s | Up to 5.4 units of flight |
| Gravity Well | 25 | 12 s | 4.5-unit diameter, 6 base damage per pulse |
| Falling Star | 38 | 42 s | 6.2-unit diameter and 62 base damage, with a 2 s stun or 0.65 s on bosses |

Quick Cast uses the cursor. Normal Cast and hotbar buttons preview the direction or impact area before a left-click commits. **Shift+R** restarts the room while **R** is assigned to Falling Star. A room retry retains fragments within the current run.

In the development Spell Lab, Storm Dragon uses the same Q/W/E/R kit alongside the selected showcase spells. Restarting the practice encounter clears the fragment counter. The [VFX Editor](../design-docs/rendering-and-vfx.md#spell-lab-vfx-editor) previews and tunes the effects at a fixed frame or during playback.

The other four actives and second passive will be designed in a later kit pass. See [campaign mechanics](campaign-mechanics.md#class-skills-and-hotbar) for the full class kit target.
