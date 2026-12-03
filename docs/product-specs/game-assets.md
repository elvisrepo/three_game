# Game assets

Floodgate presents a 3D world through a fixed orthographic camera. Evaluate assets at default gameplay zoom, where players need to recognize enemies, read attacks, and find exits. The [project status](../../PROJECT-STATUS.md#models-animation-and-equipment-visuals) describes the current asset pipeline.

## Current assets

- **Characters and equipment.** Most characters use generated 3D meshes, joint rigs, and animated GLB files. The primary Novice and Warrior use a supplied Mixamo character. Visible gear attaches to the character's rig and appears in the world and inventory preview.
- **Environments.** Three.js builds rooms from reusable pieces such as stone walls, pillars, grates, and water. The portal, entrances, and reward chest help players navigate and act.
- **Visual effects.** The campaign has attack arcs, projectiles, hit flashes, ground markers, and boss effects. Spell Lab provides a separate space to evaluate a wider range of effects.
- **Audio.** The current campaign has no integrated sound effects or music.

## Creating and reviewing assets

Start with the asset's role and a silhouette sketch or rough blockout. Check it from the gameplay camera, then refine the mesh, materials, and lighting. Rig and animate characters as needed. Use UV mapping for authored image textures and bake detail when a high-detail source needs to transfer to a lighter mesh. Verify in an encounter that collision matches the visual boundaries, attack poses line up with damage timing, and lighting keeps important cues readable.

## Proposed first pass in Ruined Floodgate

| Asset | What to test |
| --- | --- |
| Character silhouettes | Distinguish the Cistern Hexer and Sentinel by weapon, silhouette, and stance. Check that the Guardian's hammer windup reads clearly from the gameplay camera. |
| Environment | Use damp stone, grates, and water to give the Cistern an identity. Keep pillars, exits, the boss chest, and floor telegraphs easy to read during combat. |
| Gameplay sound | Start with the Guardian's windup, impact, and a cue when a Dodge avoids a hit. Add distinct sounds when a passage opens and when loot is claimed. Add footsteps and equipment movement where they help convey motion. |
| Ambience and music | Try a quiet water-and-stone ambience loop in the Cistern and short musical cues when the Guardian encounter begins and ends. If the soundtrack later adapts to gameplay, use loops and transitions that accommodate attempts of different lengths. |

The first proposed asset task is the Guardian's combat sound pass. The owner already reported that the visual fight cues were clear. Compare attempts with and without audio and ask whether players can identify the windup, feel the impact timing, and recognize a successful Dodge.
