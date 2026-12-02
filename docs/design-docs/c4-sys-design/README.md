# Floodgate C4 system design

**Current model:** [v1.dsl](v1.dsl)

Open the current model when tracing the system boundary, browser components, or deployment topology. One Structurizr workspace defines the system context, containers, browser components, and production and development deployment views.

| Version | Status | Scope |
| --- | --- | --- |
| [v1](v1.dsl) | Current | Initial baseline for the browser game, static asset origin, local saves, and development Spell Lab. |

When a change affects the modeled architecture, add the next numbered workspace (`v2.dsl`, `v3.dsl`, and so on) in the same change. Retain earlier versions, update the current link, and record what changed in the table. Record the implementation revision and checks used to verify the new model. Keep runtime contracts and regression references in the [architecture map](../../../ARCHITECTURE.md), and link the relevant [design decision](../index.md) for rationale.

## Verification

**v1 verified 2026-12-02.** Compared the model against the architecture map and implementation at `3101259`, and validated the working-tree DSL with Structurizr `2026.09.19`. All five views exported to Mermaid.

Validate each workspace with [Structurizr `validate`](https://docs.structurizr.com/validate) from the repository root.

```sh
docker run --rm -v "$PWD/docs/design-docs/c4-sys-design:/usr/local/structurizr:ro" \
  structurizr/structurizr:2026.09.19 validate -workspace v1.dsl
```

Check the modeled behavior against the [browser entry point](../../../src/main.ts), [simulation](../../../src/game.ts), [asset and renderer orchestration](../../../src/scene.ts), [save implementation](../../../src/saves.ts), and [rendering decision](../rendering-and-vfx.md). Use the [architecture verification checks](../../../ARCHITECTURE.md#do-not-regress) for behavior that changes with a new model.
