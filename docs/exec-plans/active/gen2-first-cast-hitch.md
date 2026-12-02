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
- [ ] Capture comparable before-and-after frame traces. Run `npm test`, [B5](../../../ARCHITECTURE.md#browser-verification), and the production build. Record the outcome and move this plan to [completed](../completed/) when the acceptance check passes.

## Acceptance check

| Check | Evidence required |
| --- | --- |
| First cast improvement | The before-and-after trace on the reported setup shows the large first-cast stall gone or materially reduced. Record worst frame time and time to the first visible effect, alongside the repeat-cast baseline. The FPS counter is a secondary check because it averages over half a second. |
| Time to enter the Lab | Record the readiness time before and after. If a change shifts noticeable delay to Lab startup, review that trade-off with the owner. |
| Visual quality and game rules | Compare the same cast at representative moments. Confirm its models, glow, runes, and other authored effects still appear. Confirm that both backends can cast, hit, reset, and switch tabs. |

[Rendering decision](../../design-docs/rendering-and-vfx.md) · [Chrome Performance tools](https://developer.chrome.com/docs/devtools/performance/reference)
