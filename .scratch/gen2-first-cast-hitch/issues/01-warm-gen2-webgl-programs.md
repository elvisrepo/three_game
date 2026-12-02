# 01 Warm the WebGL programs that stall Gen 2 first casts

**Status:** complete

**Blocked by:** None.

Prism Cathedral and Orbital Lance should start smoothly on WebGL 2, including later effect phases in the first second. Prepare the WebGL program variants shown to stall in the recorded render passes. The targeted change should preserve the current rendering strategy and work through normal Lab entry points. Use the [execution plan](../../../docs/exec-plans/completed/gen2-first-cast-hitch.md) for scope, baseline, timing method, and evidence.

- [x] On Chrome and Radeon 780M with WebGL 2, neither spell exceeds a 33 ms frame gap in the first second after the initial cast. Capture matched first and repeat traces, record time to the first visible effect, and verify repeat casts remain smooth.
- [x] Gen 2 time to ready increases by at most 250 ms under matched cache conditions.
- [x] Authored visuals and cast timing are preserved. Warm-up leaves no live effects, damage, camera changes, or spent cooldowns. Verify casts, hits, Reset, and bank switching on WebGL 2 and WebGPU using [B5](../../../ARCHITECTURE.md#browser-verification).
- [x] Run `npm test` and `npm run build`. Record evidence and any unresolved required checks in the execution plan.

The raw baseline and the temporary capture script are in `/tmp/floodgate-gen2-trace-cc18dee/`. The script drives Prism Cathedral and Orbital Lance at a fixed viewport and target. Use fresh browser profiles or otherwise match their cache state. Retain the owner-approved thresholds if a follow-up trial falls outside them.
