# Sunken Crucible prototype

Baseline is 4b17049. The approved increment is the boss arena and Veyr’s beam, marked pier, and recovery sequence. See the [Sunken Crucible spec](../../product-specs/sunken-crucible.md).

## Acceptance checks

- Open the arena through the development UI. Show Veyr’s rigged model, the three piers, runoff, and the lit forge at default zoom.
- Verify the beam stops at cover and hits an exposed character. Verify that the nearest pier is marked, leaving the mark avoids damage, and Veyr pauses after it erupts.
- Verify class presets, retry, and a clear with ordinary campaign combat controls. Keep the prototype isolated from campaign progress and rewards.
- Run the architecture tests, TypeScript, production build, and scoped desktop browser checks.

## Verification

Codex verified the working tree based on 4b17049 with Node 24 and Chrome 156.0.8078.47 using SwiftShader in a disposable profile.

- Inspected the [entrance](/tmp/floodgate-crucible-entrance.png), [beam windup](/tmp/floodgate-crucible-beam.png), and [marked pier](/tmp/floodgate-crucible-mark.png) at default zoom. Veyr loaded as a rigged 3D model. All three piers were visible.
- Verified in Chrome that the beam stopped at a pier, leaving the marked floor avoided the eruption, and retry reset the encounter. Scripted combat cleared the fight with level-10 Warrior, Mage, and Archer. No Continue record, XP, or loot was awarded by the prototype.
- Verified that opening the prototype URL on a production preview launched the campaign with the development controls hidden.
- All 14 architecture tests, TypeScript, the production build, and the diff check passed. Vite reported its chunk-size warning.

The approach rooms and campaign placement are future work. First-player feedback on timing and difficulty will guide those decisions.

## Veyr model revision

On the working tree based on 4b17049, replaced Veyr's placeholder geometry with a reference-led sculpt and kept the authored casting clips. Codex inspected the [model close-up](/tmp/floodgate-veyr-model.png), [default arena view](/tmp/floodgate-veyr-arena.png), and [casting pose](/tmp/floodgate-veyr-cast.png) in Chrome 156 using SwiftShader. The browser loaded the revised asset and reached both attacks with the chest cue intact. The model is 2.1 MiB with 60 meshes after batching rigid details by joint. The production build copied the exact GLB. All 14 tests, TypeScript, the production build, and the diff check passed.

## Entrance and lava bridge expansion

Verified the working tree based on `1313103` with Node 24.19.0 and Chrome 156.0.8078.47 using SwiftShader in a disposable profile.

- Chrome rendered five original rigged sentries at the entrance. Codex inspected the [sentry model](/tmp/floodgate-cinder-sentry.png), [entrance](/tmp/floodgate-crucible-entrance-sentries.png), and [lava bridge](/tmp/floodgate-crucible-lava-bridge.png). Browser input targeted a sentry and showed its attack windup. A scripted entrance clear opened the gate, then ordinary click-to-move crossed the bridge with the camera following and Veyr’s telegraph visible.
- Separate scripted combat runs used the level-10 Warrior, Mage, and Archer kits to clear the sentries, cross the bridge, and defeat Veyr. Automated coverage verified the gate, lava-edge blockers, projectile range in the entrance, the recovery on arena entry, and retry.
- All 15 tests, TypeScript, the production build, and the diff check passed. Vite reported its chunk-size warning.

## Veyr attack guide and spell effects

Codex verified the working tree based on `4e9f8da` in disposable Chrome 156 with SwiftShader. The [attack guide](/tmp/floodgate-veyr-guide.png) paused an active windup, displayed the current damage and timing, and returned focus to its button on Escape. The guide stayed hidden in the production preview.

At default zoom, inspected the [beam warning](/tmp/floodgate-veyr-beam-warning.png), [discharge at cover](/tmp/floodgate-veyr-beam-hit.png), [seal warning](/tmp/floodgate-veyr-seal-warning.png), [eruption](/tmp/floodgate-veyr-seal-eruption.png), and [burning floor](/tmp/floodgate-veyr-seal-burning.png). The covered beam dealt zero damage, the seal dealt 30 on eruption and 74 across its full lifetime, and retry cleared both effects. All 15 tests, TypeScript, the production build, and the diff check passed.

## Forge chamber expansion

Codex verified the working tree based on `96ca5e8` in disposable Chrome with SwiftShader. Inspected the [forge at its wider zoom](/tmp/floodgate-chamber-forge-overview.png) and [Burning Seal on the new floor at default zoom](/tmp/floodgate-chamber-seal-eruption.png). Scripted combat crossed the bridge and walked into the [expanded east lane](/tmp/floodgate-chamber-east-flank.png). The pier clipped Crucible Beam, Burning Seal still dealt 74 with full exposure, and retry cleared both effects. The production preview launched the campaign. The navigation suite verified the extra lane, expanded rear reach, and the entrance boundary. All 15 tests, TypeScript, the production build, and the diff check passed.

## Entrance and bridge art pass

Codex inspected the [entrance](/tmp/floodgate-crucible-approach-entrance.png) and [bridge](/tmp/floodgate-crucible-approach-bridge.png) at default play zoom in desktop Chrome 156 with SwiftShader. The working tree is based on `04584b9`. The entrance and bridge share the forge’s cut-stone finish and use their existing navigation footprints. The browser check rendered five sentries and animated lava, verified the portcullis position after clearing the sentries, moved across the bridge into the forge, and verified that resetting closed the gate. Chrome reported no shader or console errors. All 18 tests, TypeScript, the production build, and the diff check passed. Vite reported its existing chunk-size warning.
