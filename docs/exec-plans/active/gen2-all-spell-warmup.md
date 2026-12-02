# Prepare all Gen 2 first casts

The owner approved preparing all ten Gen 2 spells during the Lab’s WebGL 2 loading phase and accepted a longer load in exchange for smooth first casts. The [previous warm-up](../completed/gen2-first-cast-hitch.md) covered selected reflection programs for Prism Cathedral and Orbital Lance, with a +250 ms startup budget for that change.

## Acceptance checks

- Measure navigation to ready, keypress latency, and frame gaps on a real Radeon 780M running Chrome WebGL 2. Check independent first casts and same-page repeats, including the later phases of each of the ten spells. Keep 33 ms as the first-second target.
- Confirm that the preparation blocks casting until ready and leaves no damage, cooldowns, camera shake, or visible effects. Check Reset, bank switching, and casts and hits on both backends using [B5](../../../ARCHITECTURE.md#browser-verification).
- On direct entry and when switching to a cold Gen 2 bank, show spell preparation on a separate loading screen before revealing the arena. Verify the first ready frame, keyboard input gating, Back to Combat, and retry after a failed load. Verify that the production Lab URL still loads the campaign.
- Run `npm test`, `tsc --noEmit`, `npm run build`, and inspect the working-tree diff.

## Baseline and implementation

The Solar Lotus baseline on Chrome 156.0.8078.47 and Radeon 780M WebGL 2 recorded a 1,333.2 ms first-cast gap and a 1,360 ms keyboard event at aim point `(681, 439)`. The repeat stayed at 16.8 ms maximum. At aim point `(660, 282)`, the follow-up trace attributed the largest waits to the smoke and ember particle programs. It also found first-use work on the dummy shadows and later spell phases. Baseline artifacts are in `/tmp/floodgate-solar-lotus-webgl/` and `/tmp/floodgate-solar-followup/diagnostic/`.

The implementation advances all ten authored timelines at the live simulation rate and draws newly revealed meshes using the normal render passes. The detached canvas belongs to the same runtime the player uses. No gameplay encounter is bound during preparation. All warm-up state is reset before the renderer is exposed.

## Verification

The initial all-spell trial loaded in 20.2 seconds. Solar Lotus first and repeat casts stayed at 16.8 ms maximum in the traced 6.2-second analysis windows, with zero `GetProgramiv` calls. A shared Lab session loaded in 13.2 seconds and all ten first and repeat casts stayed at 16.8 ms over the 6.5-second cast windows. B5 passed on both hardware backends with the warm-up in place. The earlier independent run stopped at 4 of 10 during preparation after its 150-second observation window. Independent per-page evidence remains open. The trial, frame samples, and B5 captures are in `/tmp/floodgate-all-spells-warm/`.

### Loading-screen follow-up

On the working tree based on `27210d9`, Chrome 156.0.8078.47 on Radeon 780M showed the loading screen before the application module was released. The WebGL 2 run verified progress out of ten, a blocked cast key during preparation, Back to Combat, returning to the pending load, a clean ready frame, and retry after a blocked runtime module request. Solar Lotus hit on the first cast after reveal and the sampled frame gaps stayed at or below 16.8 ms. The WebGPU run showed the same loading gate, revealed the ready renderer, and cast Solar Lotus successfully. Re-entering an already prepared bank skipped loading on both backends. The production preview opened the campaign at the Gen 2 URL.

Codex inspected the loading and ready screenshots. The browser checks and captures are in `/tmp/floodgate-loading-screen-check/`. All seven architecture tests, `tsc --noEmit`, `npm run build`, and `git diff --check` passed. The verification runner closed each browser and server on exit.
