# Floodgate noun–verb diagram

The boxes name the things the player interacts with. Read each arrow as a sentence, such as “The player reads and dodges enemy attacks.”

```mermaid
flowchart TB
    player["Player character"] -->|chooses| characterClass["Class"]
    characterClass -->|defines| skills["Class skills"]
    player -->|casts| skills
    player -->|uses| basic["Basic attacks"]
    player -->|reads and dodges| attacks["Enemy attacks"]
    player -->|takes| cover["Cover"]
    cover -->|blocks some| attacks

    basic -->|damage| enemies["Enemies"]
    skills -->|damage or control| enemies
    enemies -->|telegraph| attacks
    enemies -->|include| bosses["Bosses"]
    enemies -->|award for eligible kills| xp["Experience"]
    xp -->|raises| level["Character level"]
    level -->|unlocks| skills

    bosses -->|drop| gear["Gear"]
    player -->|equips| gear
    gear -->|boosts stats or grants abilities to| player
    gear -->|can be stored in| vault["Shared City Vault"]
    vault -->|supplies gear to| other["Another character"]

    classDef playerNode fill:#304638,stroke:#a1c88b,color:#f3f4e8
    classDef combatNode fill:#24384b,stroke:#79a9cb,color:#f3f4e8
    classDef rewardNode fill:#493925,stroke:#d4ad66,color:#f3f4e8
    class player,other playerNode
    class basic,skills,attacks,cover,enemies,bosses combatNode
    class characterClass,xp,level,gear,vault rewardNode
```

## How it plays out

The player clears the Briarfields camps to awaken the Stone Guardian. Defeating the Guardian unlocks Sunken Crucible through the City Portal. The Crucible’s Cinder Sentries gate the lava bridge to Veyr. A boss drop can strengthen the current build or go into the shared City Vault for a different character.

The Water Dungeon graybox tests a separate encounter. The flooded hall introduces the sweep, and the Tide Warden repeats it under boss pressure before exposing a recovery window. The planned finale brings back stronger versions of earlier bosses before a final boss draws on all campaign elements. [Campaign mechanics](campaign-mechanics.md) · [Sunken Crucible](sunken-crucible.md) · [Combat playground and elemental dungeons](playground-and-elemental-dungeons.md)
