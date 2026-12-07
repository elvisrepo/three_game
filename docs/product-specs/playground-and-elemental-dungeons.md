# Combat playground and elemental dungeons

The existing pillars connect the campaign. Each dungeon gives the player something new to learn, its boss tests that lesson, and the final dungeon asks the player to use what they learned across the campaign.

## Core and secondary mechanics

Core combat is what the player does repeatedly inside a fight. Right-click to move or basic attack, aim and cast class skills, read enemy warnings, and reposition or Dodge. Recognize the attack, get to safety, and use the recovery window to deal damage.

Core progression works across encounters. Defeat enemies for XP, unlock skills, defeat bosses for gear, then decide what to equip before taking on a harder dungeon.

Secondary mechanics include storing gear in the City Vault, checking Possible Drops, replaying a dungeon for an item, and using level-specific shortcuts or levers where they make the route more interesting.

## Noun–verb diagram

```mermaid
flowchart LR
    Player -->|uses| Skills
    Player -->|dodges| Attacks["Enemy attacks"]
    Player -->|takes| Cover
    Cover -->|blocks| Attacks
    Skills -->|defeat| Enemies["Enemies and bosses"]
    Enemies -->|award| XP
    XP -->|unlocks| Skills
    Enemies -->|drop| Gear
    Player -->|equips| Gear
    Gear -->|changes how the player uses| Skills
    Bosses["Dungeon bosses"] -->|teach| ElementalPatterns["Elemental attack patterns"]
    Finale["Final dungeon"] -->|tests| ElementalPatterns
```

## Playground test map

The Spell Lab gives us a place to repeat casts and configure enemies. **Lab Tools → Combat Playground** opens a development-only graybox with three connected spaces.

- **Open yard.** Use distance markers to test basic attack range, spell reach, Dodge, and whether player effects obscure enemy warnings.
- **Cover room.** Use a pillar and two routes to test line of sight, ranged enemies, and whether a player can deliberately separate a pack.
- **Boss room.** Use the same Practice Guardian in the wide and narrow rooms to test a boss telegraph, the elemental hazard, and the space needed to respond. Switch between a stationary fire lane and a sweeping band of water for the first elemental comparison.

Choose Mage, Warrior, Archer, or Storm Dragon from the toolbar. The default is Mage in the wide room with fire. A selection change starts a fresh test. Press **R** to repeat the current setup, or **Shift+R** for Storm Dragon. The test uses dungeon-entry XP and restores health and mana at first boss-room entry so the earlier rooms do not bias the comparison. The playground uses the regular battle controls and has no campaign rewards or save writes.

If an attack feels fair in one room and cheap in the other, compare where players try to escape before spending time on terrain art. Ask players to describe what they did differently against Fire and Water.

The camera follows the player through doorways using the same smoothing and forward offset as Sunken Crucible. The playground keeps its wider starting zoom for reading both boss-room layouts.

### Briefing playtesters

The Playground heading asks the tester to defeat the Guardian in both layouts with the same class and hazard. For a separate first-time readability test, give the tester the gameplay objective and let them encounter the warning without additional coaching. After the fight, ask what they noticed, what they tried, and what they think hit them.

In the latest owner playtest, the Water sweep could be dodged with the right timing and dealt damage when mistimed. The narrow room felt harder and was still beatable. Keep both layouts available for comparison.

### Water Dungeon graybox

Open **Spell Lab → Lab Tools → Water Dungeon**. Clear three defenders in the flooded hall, then cross the gate to the Tide Warden in the wide arena. The first hall sweep gives the player a marked route and open side ledges. The boss uses the same warning and motion with a wider crossing, then pauses for three seconds. This prototype uses the Stone Guardian model and tests one boss attack at a time. Class selection and reset start a fresh encounter without changing campaign progress.

After the fight, ask when the player knew to move and when they found time to attack. Watch whether they can reach the boss during recovery after stepping to a side ledge or Dodging through the band.

## Experience goals and dungeon themes

| Area | What the player should learn, feel, or do |
| --- | --- |
| **Briarfields** | Learn how their class enters attack range, Dodge a clear warning, and use cover to choose which enemy to fight first. |
| **Stone Guardian** | Recognize a familiar attack in a harder fight and learn to deal damage during recovery. After a loss, be able to say what they’ll do differently. |
| **Sunken Crucible · Fire** | Step off the marked floor in the sentry room. Use that lesson when Burning Seal makes a position dangerous, and use cover to survive Veyr’s beam. |
| **Future elemental dungeons** | Learn one distinct response per element. Water could threaten lanes with sweeping currents. Ice could close off parts of the arena and make the player plan an escape early. |
| **Final dungeon** | Recognize stronger versions of earlier dungeon bosses, then read and respond to attacks from any element during the final boss fight. |

Each dungeon has a defining element such as Fire, Water, or Ice. The element shapes the way the room plays and the way it looks. Introduce the pattern in a simple situation during the approach, then use the boss to test it under pressure.

In Sunken Crucible, stepping into the center lane while sentries are alive starts a 1.5-second warning. The floor outline shows the footprint and the existing combat feed briefly explains how to respond. The flanks stay open, and defeating the sentries shuts the hazard off.

Keep one familiar signature attack per returning boss and give it one meaningful upgrade. The final boss can switch between recognizable elements and later combine familiar patterns. The goal is for the player to think, “I know what that attack does. Now I have to react while dealing with the other one.”

## Design pillars

1. **Progression you can feel.** A skill unlock or item drop should change a decision the player makes in combat.
2. **Bosses you can learn.** Players should be able to read the warning, understand why they got hit, and improve on the next attempt. This applies to elemental attacks and their stronger versions in the finale.
3. **Short approaches with a purpose.** The enemies and terrain before a boss should teach a response or make the player choose how to approach. A fire dungeon’s approach can teach the player to leave a safe spot before Veyr demands it mid-fight.

## Implementation checks

- The Water Dungeon working tree based on `39abe20` passed all 35 tests, TypeScript checking, and the production build. In headless Chrome on Linux, the Lab link opened the hall, both sweep warnings rendered, the gate opened after the pack was cleared, a right-click attack landed during the Warden’s recovery, and reset restored the hall. The production preview opened campaign character creation at the same query route. [G22 and B23](../../ARCHITECTURE.md#browser-verification)

- The working tree based on `ecce108` passed all 33 tests, TypeScript checking, and the Vite production build. [G20 and B21](../../ARCHITECTURE.md#browser-verification)
- A fresh headless Chrome profile on Linux with WebGL 2 verified the Spell Lab link, right-click movement, the three room titles, the fire warning, reset, the layout and hazard selectors, and the Storm Dragon hotbar. The production preview opened character creation with the playground controls hidden.
- The camera follow-up in the same working tree passed all 33 tests, TypeScript checking, and the production build. Headless Chrome on Linux verified the boss-room framing and reset at 968 × 945 and 1280 × 600 for Wide, and 1366 × 650 and 640 × 800 for Narrow.
- The entrance fire lane in the working tree based on `a46e4d3` passed all 34 tests, TypeScript checking, and the production build. Headless Chrome on Linux verified the warning and damage through right-click movement, plus hazard removal when the gate opens and reset on retry. [G21 and B22](../../ARCHITECTURE.md#browser-verification)
- The playtest instructions and camera follow in the same working tree passed all 34 tests, TypeScript checking, and the production build. At 968 × 945, headless Chrome verified the task, continuous camera motion through both doorways, Guardian visibility, and reset in both layouts. The campaign kept the playtest task hidden. [B21](../../ARCHITECTURE.md#browser-verification)
