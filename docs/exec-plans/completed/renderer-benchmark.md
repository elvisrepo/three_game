# Spell Lab renderer benchmark

Open **Lab Tools → Renderer Benchmark** in the development Spell Lab and click **Run benchmark**. The benchmark opens in a separate tab with an independent Training Yard. Keep it visible at a fixed window size.

The four rows cover solo Frost Lance on each render path, Frost Lance with Storm Lance, and Frost Lance with a hostile Prism Cathedral. The two solo rows prepare their respective Frost Lance render paths. The overlap rows reuse the prepared shared Frost Lance and measure the setup for the additional effect.

The first-frame metric runs from issuing the cast through submitting the next cast frame. It includes browser scheduling and draw submission. Median, 95th percentile, and maximum frame intervals cover the first half-second of spell playback in each of three repeats. These measurements describe page-level rendering behavior. A GPU trace is required to attribute time to a specific pass or shader.

## Verification

Verified the working tree based on `1e91b1e` in headless Chrome on Linux using SwiftShader WebGL 2. The reported main and shared buffers were both 914 × 352. All four rows completed with 31–50 frame intervals per row. The browser check observed legacy Frost Lance, shared Frost Lance, both player lances overlapping, and shared Frost Lance overlapping the enemy's actual Prism Cathedral. A pointer click on the Lab Tools launcher opened a separate tab. Resizing interrupted a run, and the original Test Loadout tab kept its session. The production preview hid the launcher and ignored the benchmark query. All 32 tests, the TypeScript check, the production build, and the diff check passed.

Run the benchmark on a representative hardware GPU before moving Storm Lance.

## Benchmark startup fix

The HTML startup script now skips the Combat loading screen on the benchmark route. In the working tree based on `1e91b1e`, headless Chrome on Linux with SwiftShader showed the loader on regular Combat entry, opened the visible benchmark from a pointer click in Lab Tools, and completed all four rows after clicking **Run benchmark**. Returning to Combat restored the regular Lab. All 32 tests, the TypeScript check, the production build, and the diff check passed.
