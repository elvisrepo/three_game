# Design decisions

These notes capture the reasoning behind structural choices in Floodgate. The [architecture map](../../ARCHITECTURE.md) owns the current contracts and verification references.

Use the [C4 system design](c4-sys-design/README.md) to trace the system boundary, browser components, and deployment topology. Its index identifies the current Structurizr DSL model and retains previous versions.

| Decision | Scope |
| --- | --- |
| [Durable character gear](../adr/0001-durable-character-inventory.md) | Gear ownership and checkpoint rollback with a shared vault. |
| [Rendering and VFX](rendering-and-vfx.md) | Renderer choices for the campaign and Spell Lab, WebGL 2 fallback, and the viewport and render-resolution policy. |

Record the human owner’s decision and rationale when a structural choice changes. Link the affected architecture contract and verification checks.
