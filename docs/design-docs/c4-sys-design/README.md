# Floodgate C4 system design

**Current model:** [v3.dsl](v3.dsl)

Open the current model when tracing the system boundary, browser components, or deployment topology. One Structurizr workspace defines the system context, containers, browser components, and production and development deployment views.

| Version | Status | Scope |
| --- | --- | --- |
| [v3](v3.dsl) | Current | Campaign combat and reward audio in the browser. |
| [v2](v2.dsl) | Superseded | Local characters and shared City Vault in the existing browser save boundary. |
| [v1](v1.dsl) | Superseded | Initial baseline for the browser game, static asset origin, local saves, and development Spell Lab. |

When a change affects the modeled architecture, add the next numbered workspace (`v2.dsl`, `v3.dsl`, and so on) in the same change. Retain earlier versions, update the current link, and record what changed in the table. Record the implementation revision and checks used to verify the new model. Keep runtime contracts and regression references in the [architecture map](../../../ARCHITECTURE.md), and link the relevant [design decision](../index.md) for rationale.

## Verification

**v3 verified 2026-12-03.** Validated the campaign audio working tree based on `eb63dd2` with Structurizr `2026.09.19` and compared the model with [campaign audio playback](../../../src/campaign-audio.ts) and the [architecture map](../../../ARCHITECTURE.md).

**v2 verified 2026-12-03.** Validated the City Vault working-tree DSL based on `2c4fe42` with Structurizr `2026.09.19` and compared the model with the [save repository](../../../src/saves.ts) and [architecture map](../../../ARCHITECTURE.md).

**v1 verified 2026-12-02.** Compared the model against the architecture map and implementation at `3101259`, and validated the working-tree DSL with Structurizr `2026.09.19`. All five views exported to Mermaid.

Validate each workspace with [Structurizr `validate`](https://docs.structurizr.com/validate) from the repository root.

```sh
docker run --rm -v "$PWD/docs/design-docs/c4-sys-design:/usr/local/structurizr:ro" \
  structurizr/structurizr:2026.09.19 validate -workspace v3.dsl
```

Check the modeled behavior against the [browser entry point](../../../src/main.ts), [simulation](../../../src/game.ts), [asset and renderer orchestration](../../../src/scene.ts), [save implementation](../../../src/saves.ts), and [rendering decision](../rendering-and-vfx.md). Use the [architecture verification checks](../../../ARCHITECTURE.md#do-not-regress) for behavior that changes with a new model.
