# Execution plans

## Workflow pipeline

Matt Pocock’s [engineering skills](https://github.com/mattpocock/skills/tree/main/skills/engineering) provide the workflow for larger changes. Use a skill when the user invokes it. The table shows what Floodgate carries forward from each stage.

| Stage | Upstream skill | Floodgate handoff |
| --- | --- | --- |
| Interview | [`grill-with-docs`](https://github.com/mattpocock/skills/blob/main/skills/engineering/grill-with-docs/SKILL.md) | Agreed outcome, scope, constraints, and owner decisions. Link any affected architecture or design decision. |
| Specify | [`to-spec`](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-spec/SKILL.md) | Observable acceptance criteria, verification strategy, and resolved blocking questions. Record a reason and revisit point for any agreed deferral. |
| Slice | [`to-tickets`](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-tickets/SKILL.md) | Reviewed, independently verifiable increments with explicit dependencies. |
| Implement | [`implement`](https://github.com/mattpocock/skills/blob/main/skills/engineering/implement/SKILL.md) | One unblocked increment and its evidence, checked against Floodgate’s [Definition of Done](../../AGENTS.md#definition-of-done). |

Start each `implement` run in a new session. Hand off one unblocked ticket by path and include the relevant spec or execution plan. Record acceptance criteria and settled decisions in those files so the new session can pick up the work from the handoff.

Reuse existing agreements. If new evidence changes a settled decision, reopen it before continuing dependent work. For a small, clear change, use a brief with acceptance criteria and verify it against the same quality bar.

Floodgate’s plan index and evidence records live here. If using the upstream spec or ticket skills, confirm the intended destination before publishing to an issue tracker.

## Tracking plans

Keep each plan with its baseline, next action, agreed acceptance criteria, and evidence table. Record the criterion, check, result, and revision and environment. Use the shared [Definition of Done](../../AGENTS.md#definition-of-done) for the quality bar. Move a plan from [active](active/) to [completed](completed/) once the agreed outcome is verified and required checks pass or have an explicitly agreed deferral. Update this index when a plan moves.

| Status | Plan |
| --- | --- |
| Active | [Prepare all Gen 2 first casts](active/gen2-all-spell-warmup.md) |
| Active | [Remaining Spell Lab renderer migration](active/remaining-spell-renderer-migration.md) |
| Completed | [Sunken Crucible viewport and camera](completed/crucible-viewport.md) |
| Completed | [Verdant Gate renderer migration](completed/verdant-gate-shared-renderer.md) |
| Completed | [Fire Portal renderer migration](completed/fire-portal-shared-renderer.md) |
| Completed | [Path Casting renderer migration](completed/path-casting-shared-renderer.md) |
| Completed | [Glacial Crown renderer migration](completed/glacial-crown-shared-renderer.md) |
| Completed | [Voltaic Snare renderer migration](completed/voltaic-snare-shared-renderer.md) |
| Completed | [Nova Beam renderer migration](completed/nova-beam-shared-renderer.md) |
| Completed | [Cinder Fall renderer migration](completed/cinder-fall-shared-renderer.md) |
| Completed | [Storm Lance renderer migration](completed/storm-lance-shared-renderer.md) |
| Completed | [Renderer benchmark](completed/renderer-benchmark.md) |
| Completed | [Spell Lab character picker](completed/spell-lab-character-picker.md) |
| Completed | [Frost Lance renderer pilot](completed/frost-lance-shared-renderer.md) |
| Completed | [Shared live Gen 2 renderer](completed/shared-gen2-renderer.md) |
| Completed | [Spell Lab enemy builds](completed/lab-enemy-builds.md) |
| Completed | [Reduce the Gen 2 first-cast hitch](completed/gen2-first-cast-hitch.md) |
| Completed | [City Vault](completed/city-vault.md) |
| Completed | [Sunken Crucible prototype](completed/sunken-crucible-prototype.md) |
| Completed | [Viewport and fullscreen](completed/viewport-and-fullscreen.md) |
| Completed | [Storm Dragon first kit](completed/storm-dragon-first-kit.md) |
| Completed | [Storm Dragon VFX Editor](completed/storm-vfx-editor.md) |
| Completed | [Gen 2 · Vol. 2 editor and Lab class skills](completed/vol2-editor-and-lab-class-skills.md) |
| Completed | [Briarfields outdoor campaign](completed/briarfields-outdoor-campaign.md) |
