# Voltaic Snare renderer migration

Voltaic Snare is the fifth Combat spell moved to the shared Spell Lab renderer. The TSL materials reuse the trap geometry, palette, and lifecycle. The two lightning ribbon passes and ground field retain the throw, snap, sustained field, and fade. Player and enemy casts use separate instances.

The benchmark measures the first 1.2 seconds of Voltaic Snare alone and over an active Cinder Fall crater. The loader previews the crater overlap when both effects are available. The benchmark measures that work in its Prepare column. Glacial Crown is the next Combat spell to migrate.

## Verification

Codex checked the working tree based on `c51bef0` in headless Chrome on Linux with software WebGL 2 and WebGPU. Both backends drew the lightning cage and violet ground field, kept the field visible with the active crater, and cleared it on expiry. A test target started outside at 500 HP, entered the field, and took one 22-damage hit with root and slow. A WebGL 2 check rendered simultaneous player and hostile snares as separate instances and cleared both on reset. A simulated shared preparation failure successfully used the original WebGL effect.

A first-overlap WebGL 2 trace counted three shader program links before the overlap warm-up and zero after. The final software WebGL 2 benchmark completed all ten scenarios and 30 per-cast rows. Both Snare scenarios produced frame samples, and the crater overlap reported its warm-up separately.

All 32 automated tests, TypeScript, the production build, a build with the developer Lab enabled, and the diff check passed.

## Radeon 780M benchmark

The owner completed all ten scenarios on WebGL 2 with both drawing buffers at 1903 × 678. All timings are in milliseconds.

| Scenario | Prepare | Cast 1 first frame | Median | 95th percentile | Slowest | Samples |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Voltaic Snare · shared | 245.6 | 2.9 | 16.7 | 16.8 | 16.8 | 213 |
| Voltaic Snare + Cinder Fall crater | 72.7 | 17.0 | 16.7 | 16.8 | 16.8 | 213 |

All three repetitions in each Snare scenario collected 71 samples. The remaining first-cast spikes include 51.3 ms to submit both lances and 86.1 ms to submit both lances just before Cinder Fall impact.
