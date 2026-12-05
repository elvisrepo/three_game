# Nova Beam renderer migration

Player and hostile Nova Beam now use the shared Spell Lab renderer. The TSL materials reuse the six existing visual passes and cast timing. Movement interrupts the player channel through the existing game rules. The campaign beam and the Lab fallback continue to use the legacy materials.

The benchmark samples the full 1.2-second channel of Nova Beam alone and with Cinder Fall’s crater already on the floor. A run on the owner’s Radeon 780M is pending.

## Verification

Verified the working tree based on `0885799` in headless Chrome on Linux. Software WebGL 2 and software WebGPU rendered all six visual layers and the sampled yard tiles retained their original color. Two pulses reduced a target’s health from 500 to 476. Movement removed the visual on the next draw and the target stayed at 476. Software WebGL 2 completed all eight benchmark scenarios and reconciled all 24 per-cast rows with their summaries. It drew the beam over the active crater, warmed and overlapped player and hostile Nova Beam casts, and used the legacy fallback after a simulated preparation failure. All 32 tests, the TypeScript check, the production build, and the diff check passed.
