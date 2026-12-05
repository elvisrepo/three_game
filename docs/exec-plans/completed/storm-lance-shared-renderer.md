# Storm Lance renderer migration

Move player and hostile Storm Lance to the existing shared Spell Lab renderer. Keep the original ribbon geometry, core and halo, particles, moving point light, and AbilityBook hit timing. Solo casts and overlaps with Frost Lance keep the regular Training Yard presentation. Retain the legacy visual for a failed shared-renderer startup.

## Hardware baseline

The owner ran the benchmark on an AMD Radeon 780M using WebGL 2. Both drawing buffers were 1635 × 682. Frost Lance and the legacy Storm Lance together reported 16.7 ms median, 16.7 ms at the 95th percentile, and 16.8 ms slowest across 90 intervals. The current benchmark checks that both lances use the shared renderer. After migration, the owner reran at the same buffer size and measured 16.7 ms median, 16.8 ms at the 95th percentile, and 50.1 ms slowest across 87 intervals. The first-frame time rose from 6.5 ms to 53.3 ms. Per-cast timings will show whether the slow frame was isolated to the first cast.

## Verification

Checked the working tree based on `043753b` in headless Chrome on Linux.

- Software WebGL 2 and software WebGPU both drew the bolt and particles on the shared canvas. A Gate Guard took 39 damage. Storm Lance kept its moving light and the sampled tiles away from the effect retained their original color. Both lances drew together, and encounter reset cleared the effects.
- On WebGL 2, Lab Catalog prepared a hostile Storm Lance. Enemy and player Storm Lance casts occupied independent instances on the same canvas. A simulated preparation failure activated the legacy visual.
- The built-in benchmark completed all four rows on software WebGL 2 and observed both migrated lances during the overlap. The software run checks functionality. The measurements need to be repeated on the Radeon 780M for comparison with the baseline.
- All 32 tests, the TypeScript check, the production build, and the diff check passed.
