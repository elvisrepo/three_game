# Frost Lance renderer pilot

The owner approved porting Frost Lance as the first Combat spell on the shared Spell Lab renderer.

- Keep the existing crystal geometry, eruption timeline, and AbilityBook rules for hit timing, damage, and slow.
- Draw player and enemy Frost Lance casts in the shared scene alongside Gen 2 spells. Keep the Training Yard tiles and a working visual fallback if the shared renderer fails to start.
- Prepare Frost Lance before its first live cast without loading Gen 2 spell banks or the showcase environment. Compare first-use and frame timing with the legacy route on WebGL 2. Check the shared effect on software WebGPU as well.
- Verify the production build excludes the development-only Frost Lance renderer.

## Verification

Verified the working tree based on `0baf317`, including the shared Gen 2 renderer changes, in Chrome 156 on Linux at a 960 × 720 window size.

| Check | Result |
| --- | --- |
| Regular Combat entry | Passed on software WebGL 2. The loader left a clean encounter. Frost Lance and legacy Storm Lance displayed together. |
| Test Loadout and enemy casts | Passed on software WebGL 2 and software WebGPU. Frost Lance hit once for 28 damage and applied slow. A player Frost Lance and hostile Prism Cathedral shared the full render. A hostile Frost Lance also displayed. Restart cleared the casts. |
| Lazy loading | Passed. A solo Frost Lance did not fetch either Gen 2 spell suite or the showcase HDR environment. |
| Static and production | `npm test` passed all 32 tests. `tsc --noEmit`, `npm run build`, and `git diff --check` passed. The production build excludes the development renderer chunks. |

The final software WebGL 2 comparison used the Test Loadout button in clean browser profiles. The legacy path was selected by simulating a shared-renderer startup failure. Time from the first click to the first cast frame was 418 ms on the legacy path and 733 ms on the shared path. The median frame interval during the first 0.7 seconds of simulated cast time was 32 ms on the legacy path and 64 ms on the shared path. These are short software-rendering samples. Hardware GPU performance and parity remain unverified. Profile the shared path on a representative device before migrating the remaining Combat spells.

## Combat lighting regression

A solo Frost Lance now draws its crystals over the regular Combat scene. In the working tree based on `0baf317`, headless Chrome on Linux with software WebGL 2 showed identical base-scene pixels on both sides of the cast, visible crystals on a transparent overlay, and overlapping Frost Lance and Storm Lance visuals. All 32 tests, the TypeScript check, the production build, and the diff check passed.

## Follow-up before moving Storm Lance

At 960 × 720 in headless Chrome on Linux with software WebGL 2, first use from Test Loadout took 449 ms on the legacy fallback and 849 ms on the shared path. Median frame intervals were 34 ms and 57 ms over 16 and 10 intervals respectively. Frost Lance plus Storm Lance in the Combat bank had a 60 ms median over eight overlapping frame intervals. Frost Lance overlapping a hostile Prism Cathedral in Test Loadout had a 179 ms median over eight intervals. These short samples use different encounter setups and do not establish hardware GPU performance. The browser environment had no hardware GPU device available. Storm Lance remains on the main renderer pending a representative hardware comparison.
