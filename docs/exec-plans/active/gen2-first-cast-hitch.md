# Reduce the Gen 2 first-cast hitch

**Status:** Active plan. Baseline profiling is the next step.

## Outcome

Make a first cast feel responsive while retaining the authored Gen 2 look and predictable cast timing. The [project performance notes](../../../PROJECT-STATUS.md#frame-rate-and-first-cast-performance) capture the playtest observation. The cause is unconfirmed.

## Execution checklist

- [x] Reproduce the symptom in playtesting. Some first casts briefly read about 15 FPS from a 60 FPS baseline on Chrome and the Radeon 780M. Repeated casts were smooth.
- [ ] Record idle, first-cast, and repeat-cast frame times on the reported WebGL 2 setup. Use a fresh page for each first-cast trial, and record whether the browser profile or shader cache was also fresh. Pick an affected spell, then use Prism Cathedral or Orbital Lance as additional coverage. Keep the viewport, zoom, and aim point fixed.
- [ ] Separate time spent creating pooled effects, compiling shaders or pipelines, uploading resources, and repeatedly rendering the effect. Examine the Chrome Performance frame trace and compare with an equivalent record on WebGPU where available. Record time from opening Gen 2 to being able to cast.
- [ ] Choose the smallest change that addresses the measured cost. Candidate changes include constructing selected instances ahead of casting and compiling the material and pass combinations that actually stall. Review the existing [ability prewarm hook](../../../src/gen2-vfx/abilities/AbilityManager.js) and [post-processing compile helper](../../../src/gen2-vfx/postprocessing/PostProcessing.js). Confirm their rendered coverage before assuming they warm every shader.
- [ ] Verify that warm-up leaves the scene clean. A cast starts at the intended point, cooldowns behave normally, and preview work leaves no particles, damage, or camera effects. Exercise Reset and bank switching while preparing or casting a spell.
- [ ] Capture comparable before-and-after frame traces. Run `npm test`, [B5](../../../ARCHITECTURE.md#browser-verification), and the production build. Record the outcome below and apply the [Definition of Done](../../../AGENTS.md#definition-of-done) before moving the plan to [completed](../completed/).

## Acceptance criteria

After recording the baseline, agree on a measurable first-cast improvement and an acceptable startup budget with the owner before implementing a fix.

| ID | Required behaviour |
| --- | --- |
| A1 | On the reported Radeon 780M and Chrome/WebGL 2 setup, first casts meet the agreed improvement in worst frame time and time to first visible effect. Repeat casts remain smooth. |
| A2 | Time from opening Gen 2 to being able to cast stays within the agreed startup budget. |
| A3 | The authored visuals and cast timing remain intact. Both backends still cast, hit, reset, and switch tabs correctly. Preparing an effect leaves the scene and combat state clean. |

## Completion evidence

The reported FPS drop is a playtest observation. A baseline trace and delivered fix are pending.

| Criterion | Check | Result | Revision and environment |
| --- | --- | --- | --- |
| A1 | Link matched first-cast and repeat-cast traces before and after the fix. Record the spell, worst frame time, and time to first visible effect. | Pending baseline and target agreement | Target is the reported Radeon 780M and Chrome/WebGL 2. Record Chrome version, viewport, zoom, aim point, and cache state. |
| A2 | Compare Gen 2 time to ready before and after under the same conditions. | Pending baseline and budget agreement | Record both revisions and renderer backend. |
| A3 | Compare representative cast frames and run [B5](../../../ARCHITECTURE.md#browser-verification), including warm-up, reset, and bank switching. Link captures or a dated run record. | Pending implementation | Record the delivered revision, browser, both backend runs, and the visual reviewer. |
| Shared quality bar | Run `npm test` and `npm run build`. Review the diff and affected docs for the delivered change. | Pending implementation | Record the delivered revision and check results. |

[Rendering decision](../../design-docs/rendering-and-vfx.md) · [Chrome Performance tools](https://developer.chrome.com/docs/devtools/performance/reference)
