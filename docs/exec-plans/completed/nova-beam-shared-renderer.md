# Nova Beam renderer migration

Player and hostile Nova Beam now use the shared Spell Lab renderer. The TSL materials reuse the six existing visual passes and cast timing. Movement interrupts the player channel through the existing game rules. The campaign beam and the Lab fallback continue to use the legacy materials.

The benchmark samples the full 1.2-second channel of Nova Beam alone and with Cinder Fall’s crater already on the floor. On the owner’s Radeon 780M, solo Nova Beam stayed within 16.8 ms across all three casts. The first crater overlap took 55.0 ms to submit and showed a 33.3 ms longest playback interval. The later repeats stayed within 16.8 ms.

## Verification

Verified the working tree based on `0885799` in headless Chrome on Linux. Software WebGL 2 and software WebGPU rendered all six visual layers and the sampled yard tiles retained their original color. Two pulses reduced a target’s health from 500 to 476. Movement removed the visual on the next draw and the target stayed at 476. Software WebGL 2 completed all eight benchmark scenarios and reconciled all 24 per-cast rows with their summaries. It drew the beam over the active crater, warmed and overlapped player and hostile Nova Beam casts, and used the legacy fallback after a simulated preparation failure. All 32 tests, the TypeScript check, the production build, and the diff check passed.

## Crater overlap warm-up

The full Chrome benchmark trace showed six WebGL program links in the shared draw of the first Nova Beam over an active crater. The following casts reused those programs. The loader now renders that combination once when both effects are available. It refreshes the overlap warm-up after the shared environment first changes. The benchmark reports the overlap preparation separately.

Compared two fresh Chrome profiles on Linux with SwiftShader WebGL 2 in the working tree based on `efeba78`. With the Nova-specific warm-up bypassed, the first overlap linked six programs and its CPU render took 261.8 ms. With the warm-up active, it linked zero programs during playback and the same render took 3.2 ms. The benchmark charged 299.0 ms to preparation. These are software-rendering measurements. The Radeon 780M result after the fix is pending.

Both benchmark runs completed all eight rows. A separate Test Loadout check kept an active Cinder Fall instance through the initial overlap warm-up and the first Gen 2 environment load. The matching warm-up was reused on a repeat request. All 32 tests, the TypeScript check, the production build, and the diff check passed.
