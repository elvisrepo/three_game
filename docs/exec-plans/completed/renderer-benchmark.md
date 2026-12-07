# Spell Lab renderer benchmark

Open **Lab Tools → Renderer Benchmark** in the development Spell Lab and click **Run benchmark**. The benchmark opens in a separate tab with an independent Training Yard. Keep it visible at a fixed window size.

The benchmark compares solo Frost Lance on each render path, Frost Lance with Storm Lance, Frost Lance with a hostile Prism Cathedral, Cinder Fall alone and with both lances, Nova Beam and Voltaic Snare alone and over Cinder Fall’s crater, Glacial Crown alone and alongside Voltaic Snare, each of the three Path Casting spells, Fire Portal, and Verdant Gate alone and alongside Fire Portal. The solo Frost Lance rows prepare their respective render paths. The overlap rows reuse prepared effects. The three-spell row, both crater rows, and the Crown-plus-Snare row report their separate overlap warm-ups in the Prepare column.

The first-frame metric runs from issuing the cast through submitting the next cast frame. It includes browser scheduling and draw submission. Median, 95th percentile, and maximum frame intervals cover half a second of spell playback in most rows and the full 1.2-second channel in the two Nova Beam rows. The Voltaic Snare and Glacial Crown rows sample 1.2 seconds, covering the snare’s snap and the crown’s rising blades. Each scenario repeats three times. Fire Trail, Water Surge, and Fault Line follow the same curved route to a stationary target. Sampling covers travel and half a second after impact. Fire Portal samples its first 1.5 seconds. The Verdant Gate rows sample the first 3.25 seconds to cover construction and opening. The run reports an error if a Path Casting spell misses or fails to prepare on the shared renderer. Solo Cinder Fall includes its 0.65-second flight before that impact window. In the three-spell row, the lances cast just before the meteor lands and start the measurement. The Nova Beam and Voltaic Snare overlaps begin after the crater forms. The Per-cast timings panel opens after the run and shows each repeat’s first-frame time, slowest frame, and sample count. These measurements describe page-level rendering behavior. A GPU trace is required to attribute time to a specific pass or shader.

## Verification

Verified the working tree based on `1e91b1e` in headless Chrome on Linux using SwiftShader WebGL 2. The reported main and shared buffers were both 914 × 352. All four rows completed with 31–50 frame intervals per row. The browser check observed legacy Frost Lance, shared Frost Lance, both player lances overlapping, and shared Frost Lance overlapping the enemy's actual Prism Cathedral. A pointer click on the Lab Tools launcher opened a separate tab. Resizing interrupted a run, and the original Test Loadout tab kept its session. The production preview hid the launcher and ignored the benchmark query. All 32 tests, the TypeScript check, the production build, and the diff check passed.

The pre-migration hardware run on the Radeon 780M cleared the Storm Lance pilot. The current two-lance row now verifies that both spells use the shared renderer. Compare at the same window size before migrating another Combat spell. [Storm Lance migration](storm-lance-shared-renderer.md)

## Benchmark startup fix

The HTML startup script now skips the Combat loading screen on the benchmark route. In the working tree based on `1e91b1e`, headless Chrome on Linux with SwiftShader showed the loader on regular Combat entry, opened the visible benchmark from a pointer click in Lab Tools, and completed all four rows after clicking **Run benchmark**. Returning to Combat restored the regular Lab. All 32 tests, the TypeScript check, the production build, and the diff check passed.

## Per-cast timings

In the working tree based on `043753b`, headless Chrome on Linux with SwiftShader WebGL 2 completed all four scenarios and showed 12 per-cast rows. For each scenario, Cast 1’s first frame, the maximum of all three slowest frames, and the sum of their sample counts matched the summary. The browser check also passed resize cancellation and Lab tab isolation. All 32 tests, the TypeScript check, the production build, and the diff check passed.

## Path Casting scenarios

Codex verified the working tree based on `a189b20` in Linux headless Chrome with SwiftShader WebGL 2 at a 680 × 480 CSS viewport and 0.65 device pixel ratio. The full page completed all 15 scenarios and 45 per-cast rows. Fire Trail, Water Surge, and Fault Line each hit the target in all three casts, reported the shared backend and preparation time, and matched their per-cast sample totals. The run used software rendering. Hardware timing remains open. All 32 tests, TypeScript, the production build, the developer Lab build, and the diff check passed.
