# Spell Lab enemy builds

Baseline `15839d0` with the existing cursor and hitbox controls in the working tree.

- Spawn an entire group in a single action with custom HP, flat armor, outgoing damage, and optional native attacks. Preserve the yard capacity and single-boss rule. Restarting recreates the same builds.
- Assign and remove any spell from the six Spell Lab banks. Enemies aim at the player, warn before casting, and respect range, cover and cooldowns. Combat spells use their combat rules. Showcase spells use hostile practice effects that can run alongside any player bank.
- Keep test enemies and their builds within the current Lab session. Verify campaign isolation, batch validation, real combat outcomes, and browser controls.

## Verification

Verified the working tree based on `15839d0` in Node 24.19.0 and Chrome 156 on Linux. Complete as of 2026-12-05.

| Criterion | Check | Result |
| --- | --- | --- |
| Custom groups and combat | `npm test` exercises atomic batches, boss and capacity limits, armor, restarts, and all 48 hostile spells. | 31 passed |
| Lab controls and spell damage | Chrome exercised the bank filter, spell assignment and removal, three customized Gate Guards, Frost Lance and Ink Kraken damage, restart, and session reset. | Passed |
| Existing catalog controls and isolation | Chrome verified Veyr and gear previews, live hitboxes, zoom, gear restrictions, Tide Ward, campaign save isolation, and the hidden production catalog. | Passed |
| Static and production | `tsc --noEmit`, `git diff --check`, and `npm run build`. | Passed |

## Authored Gen 2 enemy effects

Verified the working tree based on `58bdc14` in Chrome 156 on Linux. From Combat, one Gate Guard cast Prism Cathedral, Sand Djinn, and Paper Dragon with their assigned bank timelines. WebGL 2 frame captures showed the authored effects on the Training Yard tiles. The software Vulkan WebGPU run verified the active runtimes, terrain selection, and restart cleanup. Two runs with the default headless GPU options reported a dropped WebGPU instance. Hardware WebGPU was unavailable in this verification environment.

`npm test` passed 32 checks including the hostile Gen 2 cast slot and reset. `tsc --noEmit`, `git diff --check`, and `npm run build` passed.

## Shared yard tiles and player cast visibility

Verified the working tree based on `58bdc14` in Chrome 156 with WebGL 2. Frost Lance and Arcane Bolt displayed during Prism Cathedral’s hostile timeline. A player Gen 2 cast took over the playback slot. Both live Gen 2 canvases and Test Loadout used the standard Training Yard tiles. All 32 tests, the TypeScript check, the production build, and `git diff --check` passed.

## Simultaneous player and enemy effects

Verified the working tree based on `58bdc14` in Chrome 156 on Linux. Two hostile Prism Cathedral casts overlapped with the player's Prism Cathedral, Paper Dragon, and Frost Lance through Test Loadout. The WebGL 2 capture showed both Gen 2 layers and the Combat effect together on the standard tiles. Software Vulkan WebGPU passed the same runtime, error, and restart checks. Pixel readback confirmed visible effect pixels and clear background pixels in both WebGPU layers. The simulation test confirmed that both hostile hits resolve during a player cast and that finishing one cast leaves the others active. All 32 tests, the TypeScript check, the production build, and `git diff --check` passed.
