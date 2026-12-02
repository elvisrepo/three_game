# Reduce the Gen 2 first-cast hitch

**Status:** Complete. Required checks passed on the reviewed working tree.

## Outcome

Make a first cast feel responsive while retaining the authored Gen 2 look and predictable cast timing. The [project performance notes](../../../PROJECT-STATUS.md#frame-rate-and-first-cast-performance) capture the playtest observation. The baseline below identifies synchronous WebGL program preparation as one contributor.

## Execution checklist

- [x] Reproduce the symptom in playtesting. Some first casts briefly read about 15 FPS from a 60 FPS baseline on Chrome and the Radeon 780M. Repeated casts were smooth.
- [x] Record idle, first-cast, and repeat-cast frame times on the reported WebGL 2 setup. Use a fresh page for each first-cast trial, and record whether the browser profile or shader cache was also fresh. Pick an affected spell, then use Prism Cathedral or Orbital Lance as additional coverage. Keep the viewport, zoom, and aim point fixed.
- [x] Inspect pooled effect construction, program preparation, and repeat rendering in the Chrome Performance trace. Compare with the equivalent WebGPU record and measure time to ready. The traces identify WebGL program waits as a first-cast cost. Upload costs were not independently quantified.
- [x] Prepare the materials and pass combinations that stall. Use the [ability prewarm hook](../../../src/gen2-vfx/abilities/AbilityManager.js) to reuse the first instance and compile against the [planar reflection pass](../../../src/gen2-vfx/world/PlanarReflection.js) identified by the trace.
- [x] Verify that warm-up leaves the scene clean. A cast starts at the intended point, cooldowns behave normally, and preview work leaves no particles, damage, or camera effects. Exercise Reset and bank switching while preparing or casting a spell.
- [x] Capture comparable before-and-after frame traces. Run `npm test`, [B5](../../../ARCHITECTURE.md#browser-verification), and the production build. Record the outcome below and apply the [Definition of Done](../../../AGENTS.md#definition-of-done).

## Acceptance criteria

The owner approved the first-cast and startup targets after reviewing the WebGL 2 traces.

| ID | Required behaviour |
| --- | --- |
| A1 | On the reported Radeon 780M and Chrome/WebGL 2 setup, the worst frame gap in the first second after the first cast is at most 33 ms for both Prism Cathedral and Orbital Lance. Record time to first visible effect and verify repeat casts remain smooth. |
| A2 | Under matched cache conditions, time from opening Gen 2 to being able to cast increases by at most 250 ms. |
| A3 | The authored visuals and cast timing remain intact. Both backends still cast, hit, reset, and switch tabs correctly. Preparing an effect leaves the scene and combat state clean. |

## Completion evidence

### 2026-12-02 WebGL 2 baseline

Recorded at `cc18dee` on Chrome 156.0.8078.47 with Radeon 780M, ANGLE/Mesa 25.3.6, and the Gen 2 WebGL 2 backend. Both runs used a 1280×800 viewport, device pixel ratio 1, default zoom, and aim point `(681, 439)` in CSS pixels. Prism Cathedral ran in a fresh Chrome profile. Orbital Lance ran on a fresh page in the same profile. The system and driver shader caches were retained. Each run recorded one first cast and one same-page repeat at the default cooldown.

| Spell | Worst idle frame interval | Worst first-cast frame interval | Worst repeat-cast frame interval | Navigation to Gen 2 ready |
| --- | ---: | ---: | ---: | ---: |
| Prism Cathedral | 16.8 ms | 66.7 ms | 16.8 ms | 1.82 s |
| Orbital Lance | 16.8 ms | 50.0 ms | 16.8 ms | 0.78 s |

Frame intervals are consecutive `requestAnimationFrame` timestamps. Idle spans the second before the keypress, and each cast window covers the first second after its keypress. The renderer main thread spent about 140 ms for Prism Cathedral and 83 ms for Orbital Lance in WebGL `GetProgramiv` calls during those first-cast windows, with corresponding GPU-process command-buffer work and program-link events. Neither repeat window contained those calls. This identifies synchronous WebGL program preparation waits as a first-cast cost. The traces do not attribute every slow frame to those waits.

Raw Chrome traces and timing samples were saved locally under `/tmp/floodgate-gen2-trace-cc18dee/`. The files are `prism-cathedral.json.gz`, `orbital-lance.json.gz`, and their matching `-samples.json` files. The matched verification below adds first visible effect timing and a WebGPU comparison.

### 2026-12-02 Matched hardware verification

An isolated copy of `cc18dee` and the implementation working tree ran sequentially on Chrome 156.0.8078.47 with ANGLE OpenGL ES on Radeon 780M, Mesa 25.3.6. Both used headless Chrome with extensions disabled, the same 1280×800 viewport at device pixel ratio 1, default zoom, and fixed aim at `(681, 439)`. Each run used a new browser profile for Prism Cathedral, then a fresh page in that same profile for Orbital Lance. System and driver shader caches were retained. Each cast used the default cooldown. Both recorders used the same trace categories, including Chrome filmstrip screenshots, with no trace data loss. The original traces above remain available.

| Spell | Worst idle gap, before → after | Worst first gap, before → after | Worst repeat gap, before → after | First visible effect, before → after | Navigation to ready, before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prism Cathedral | 16.8 → 16.8 ms | 83.4 → 16.8 ms | 16.8 → 16.8 ms | 127.1 → 43.3 ms | 2153.7 → 2261.4 ms (+107.7 ms) |
| Orbital Lance | 16.7 → 16.8 ms | 66.7 → 16.8 ms | 16.8 → 16.8 ms | 121.6 → 51.1 ms | 913.3 → 969.7 ms (+56.4 ms) |

The recorder measures consecutive animation-frame timestamps. The first visible effect is the first retained filmstrip image showing the cast rune at the aim point. These timestamps bound when the change became visible because Chrome samples screenshots. Startup runs from navigation to the backend-ready notice and the recorder also checks that the spell button is enabled.

In the matched baseline, the first-second renderer thread spent 134.6 ms in 24 `GetProgramiv` calls for Prism Cathedral and 87.8 ms in 12 calls for Orbital Lance. Both counts fell to zero after preparation. The diagnostic trace attributed the early links to the HDR planar reflection pass. The change compiles the measured early mesh variants there before exposing the runtime, reuses the same pooled instances and HDR texture, and overlaps compilation with asset loading. The casts themselves still run their original timelines. Programs first reached after the one-second window remain outside this ticket.

The matched raw traces, timing samples, recorders, and first-cast filmstrips are in `/tmp/floodgate-gen2-pair-before-1202/` and `/tmp/floodgate-gen2-pair-after-1202/`. The isolated program diagnostic is in `/tmp/floodgate-gen2-diagnostic-1202/`.

Codex, the implementation agent, visually compared matched capture frames through Prism Cathedral’s beam, spectrum fan, ignition, and shatter, and Orbital Lance’s reticles, charge, beam, and lingering ring. The representative phase sheets are in `/tmp/floodgate-gen2-film-1202/`.

The equivalent post-change WebGPU capture used the same Radeon 780M via Vulkan/RADV 25.3.6, with Chrome’s WebGPU option enabled. Prism Cathedral recorded 66.7 ms first and 16.8 ms repeat with ready at 885.9 ms. Orbital Lance recorded 33.3 ms first and 16.8 ms repeat with ready at 755.3 ms. Neither trace had first-second `GetProgramiv` calls or trace data loss. The owner-approved timing targets apply to WebGL 2. The WebGPU traces and samples are in `/tmp/floodgate-gen2-webgpu-traces-1202/`.

### 2026-12-02 B5 and build checks

On both Radeon 780M backends, the browser check entered Gen 2 from Combat, switched out and reset during loading, then returned and verified the backend-ready message. It observed zero defeats and available spell controls before the first cast. Each of the ten Gen 2 spells rendered and defeated two targets at aim point `(660, 282)`. Reset restored all four enemies and enabled the spell controls. The check cast Frost Lance in Combat and Dragonfire Circle in Cinematic, switched away from Orbital Lance after its reticles started, and switched from a running Cinematic cast back into Gen 2. The defeat count stayed stable across each switch, the Gen 2 canvas visibility followed the bank, and a subsequent Prism Cathedral cast hit again.

Codex, the implementation agent, inspected screenshots from both backends for the authored effects, clean idle and Reset views, and absence of stale effects when switching. The browser script, JSON assertions, and screenshots are in `/tmp/floodgate-gen2-b5-1202/`. The browser log recorded a favicon 404 on each backend.

`npm test` passed all seven architecture tests on Node 24.19.0. `tsc --noEmit` passed with TypeScript 5.9.3. `npm run build` passed on Vite 8.4.0 and emitted its chunk-size warning. `git diff --check` passed. Command logs are `/tmp/floodgate-gen2-final-tests-1202.log` and `/tmp/floodgate-gen2-final-build-1202.log`.

### 2026-12-02 Review and final rerun

The Codex Standards and Spec reviewers reviewed `cc18dee...27210d9` and checked the follow-up source diff. The Standards review led to a shared model key and reflection exclusion list, backend detection through Three’s renderer flag, updated model-cache documentation, and HDR loading after successful runtime construction. The Spec review found no gaps. The follow-up stays in the working tree on top of `27210d9`.

| Spell | Worst idle gap | Worst first gap | Worst repeat gap | First visible effect | Navigation to ready | Ready delta from matched baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Prism Cathedral | 16.8 ms | 16.8 ms | 16.8 ms | 50.4 ms | 2123.7 ms | −30.0 ms |
| Orbital Lance | 16.8 ms | 16.8 ms | 16.7 ms | 49.4 ms | 950.5 ms | +37.2 ms |

The reviewed working tree used a fresh profile with the same WebGL 2 settings as the matched control. Both first and repeat cast windows had zero `GetProgramiv` calls. Codex inspected the new phase sheets and both B5 screenshot sets. All ten Gen 2 spells rendered and hit targets on both backends. Reset and switching across Gen 2 passed. B1 also passed for all Lab entries on the Vite development server and the campaign entry in production preview. The seven architecture tests, TypeScript check, Vite production build, and diff whitespace check passed again.

The final WebGPU comparison reused the B5 profile on fresh pages. Prism Cathedral recorded a 66.6 ms first-cast gap with ready at 790.6 ms. Orbital Lance recorded 16.8 ms with ready at 637.9 ms. Both repeat gaps were 16.8 ms. The WebGPU traces are in the final evidence directory under `webgpu-traces/`.

The final WebGL 2 traces, samples, screenshots, browser results, and command logs are in `/tmp/floodgate-gen2-reviewed-1202/`. The earlier runs and the original baseline remain available in the directories above.

| Criterion | Check | Result | Revision and environment |
| --- | --- | --- | --- |
| A1 | Compare matched first-cast and repeat-cast frames and the first visible cast effect. | Passed. Both first and repeat casts stayed at or below 16.8 ms in the measured window. | `cc18dee` and reviewed working tree on `27210d9`, Radeon 780M WebGL 2. |
| A2 | Compare Gen 2 time to ready under the same cache conditions. | Passed. Startup changed by −30.0 ms and +37.2 ms. | Same matched hardware run. |
| A3 | Compare representative cast frames and run [B5](../../../ARCHITECTURE.md#browser-verification), including warm-up, Reset, and bank switching. | Passed on both backends. | Reviewed working tree on Chrome 156 and Radeon 780M. Codex inspected the captures. |
| Shared quality bar | Run `npm test`, `tsc --noEmit`, and `npm run build`. Run B1 and review the diff and affected docs. | Passed. Both review axes complete. | Reviewed working tree on Node 24.19.0. |

[Rendering decision](../../design-docs/rendering-and-vfx.md) · [Chrome Performance tools](https://developer.chrome.com/docs/devtools/performance/reference)
