# Game assets

Floodgate presents a 3D world through a fixed orthographic camera. Evaluate assets at default gameplay zoom, where players need to recognize enemies, read attacks, and find exits. The [project status](../../PROJECT-STATUS.md#models-animation-and-equipment-visuals) describes the current asset pipeline.

## Current assets

- **Characters and equipment.** Most characters use generated 3D meshes, joint rigs, and animated GLB files. The primary Novice and Warrior use a supplied Mixamo character. Visible gear attaches to the character's rig and appears in the world and inventory preview.
- **Environments.** Three.js builds rooms from reusable pieces such as stone walls, pillars, grates, and water. The portal, entrances, and reward chest help players navigate and act.
- **Visual effects.** The campaign has attack arcs, projectiles, hit flashes, ground markers, and boss effects. Spell Lab provides a separate space to evaluate a wider range of effects.
- **Audio.** The campaign plays original synthesized cues for the Stone Guardian’s sweep and rune windups, Guardian impacts, a successful Dodge, an opened dungeon passage, and claimed loot. The clips are packaged as mono WAV files. Browser playback starts after the first click or keypress.

## Creating and reviewing assets

Start with the asset's role and a silhouette sketch or rough blockout. Check it from the gameplay camera, then refine the mesh, materials, and lighting. Rig and animate characters as needed. Use UV mapping for authored image textures and bake detail when a high-detail source needs to transfer to a lighter mesh. Verify in an encounter that collision matches the visual boundaries, attack poses line up with damage timing, and lighting keeps important cues readable.

## Proposed first pass in Ruined Floodgate

| Asset | What to test |
| --- | --- |
| Character silhouettes | Distinguish the Cistern Hexer and Sentinel by weapon, silhouette, and stance. Check that the Guardian's hammer windup reads clearly from the gameplay camera. |
| Environment | Use damp stone, grates, and water to give the Cistern an identity. Keep pillars, exits, the boss chest, and floor telegraphs easy to read during combat. |
| Gameplay sound | The first pass covers the Guardian, a successful Dodge, passage openings, and loot. Check cue recognition and volume in play. Consider footsteps and equipment movement where they help convey motion. |
| Ambience and music | Try a quiet water-and-stone ambience loop in the Cistern and short musical cues when the Guardian encounter begins and ends. If the soundtrack later adapts to gameplay, use loops and transitions that accommodate attempts of different lengths. |

The owner reported that the visual fight cues were clear before the audio pass. Compare attempts with and without audio and ask whether players can identify the windup, feel the impact timing, and recognize a successful Dodge.

## First audio pass verification

Codex verified the working tree based on `eb63dd2` with Chrome 156.0.8078.47 in a disposable desktop browser profile. The browser decoded and played all six clips after input, played the evade cue on a timed Dodge, stopped the winding-up cue on retry, and fetched no campaign audio in Spell Lab. The browser check also exercised the passage clear and inventory claim cues. Twelve automated tests, TypeScript, the production build, and the C4 model validation passed. The volume and feel comparison still needs a player listening pass.
