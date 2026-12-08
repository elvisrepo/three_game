# Rendering and VFX

**Status:** Implemented

## Decision and rationale

| Decision | Rationale |
| --- | --- |
| Keep the campaign and the older Lab banks on the main WebGL renderer for the first migration step. Share one on-demand Three.js renderer and canvas between both live Gen 2 banks. | The owner approved this as the first step toward rendering every spell bank on one Three.js renderer. Gen 2 already uses TSL. Keeping its live banks together lets us verify shared depth, lighting, and post-processing before porting the older GLSL effects. |
| Prefer a WebGPU device for Gen 2 and use the Three.js WebGL 2 backend when a device is unavailable. | Chrome on the tested Radeon 780M reported an available adapter in its diagnostics, but Core and Compatibility requests from the game tab both returned none. The WebGL 2 backend ran the same Gen 2 effect assets in that browser. |
| Share gameplay state, camera framing, and input across the Lab renderers. | One encounter model makes it possible to evaluate a cast with Floodgate’s controls, targeting, and practice enemies. Switching a renderer should preserve the player’s ability to aim, move, and reset. |
| Preserve the source spell choreography and visual materials. | Playtesting identified the layered particles, glowing marble, runes, and reflections as important to the intended look. Treat a visible quality reduction as a product trade-off. |

The separate renderer brings additional GPU resources and render passes while Gen 2 is selected. Changes to that renderer boundary or the visual-quality target belong to the human project owner. The current contracts and browser checks are in [Architecture](../../ARCHITECTURE.md#structural-decisions-and-ownership).

All live Spell Lab banks and Test Loadout use the standard Training Yard tiles. The VFX Editor can still preview the authored marble presentation. Both live Gen 2 banks share that yard, camera, lights, reflection pass, and the Volume 2 post-processing pipeline. One depth prepass writes both the hardware depth sampled by Gen 2 and the linear depth sampled by Volume 2. Each cast keeps its own timeline and target binding. When older effects require the main renderer, the combined Gen 2 output becomes one transparent layer over it. Screen refraction is then scoped to that layer.

All six Combat spells share the live renderer. Their TSL materials reuse the existing ice crystal and lightning ribbon geometry and cast drivers. Storm Lance keeps its core and halo passes, impact particles, and moving point light. Cinder Fall reuses the meteor and crater drivers, including the flight arc, hot debris, smoke, and lingering crater. Nova Beam keeps its core, shell, halo, coils, rings, and muzzle orb. Movement ends the player’s channel and clears its visual on the next draw. Voltaic Snare keeps its core and halo ribbons and its animated ground field. The same trap driver handles the leash, snap, and fade on both render paths. Glacial Crown keeps its hollow ice sheet, rising faceted blades, reflections, and local frost light. The regular scene receives the local cast lights when the effects draw over it. AbilityBook handles timing, damage, root, and slow. The Combat loader warms all six spells without fetching either Gen 2 bank or its HDR environment. When Storm Lance and Cinder Fall are ready, it draws their combined lighting once during flight and impact. It also draws Nova Beam and Voltaic Snare over an active crater, and Glacial Crown alongside Voltaic Snare, when those effects are available. The warm-up uses preview casts and preserves active casts. With no active Gen 2 cast in Combat or Test Loadout, the effects draw over the regular Training Yard. When an active Gen 2 cast draws the full shared scene, the effects participate in its post-processing. Each migrated spell has a legacy visual fallback if shared preparation fails.

Fire Trail, Water Surge, and Fault Line use the same shared renderer and keep the existing path drivers and endpoint hit timing. The shared scene draws the standard courtyard with Path Casting’s bloom, reflection, distortion, and impact flash. Shared Path and Combat effects can overlap. During casts that also need legacy world effects, the shared canvas uses the existing transparent overlay, where refraction applies to the shared layer. Setup failures use the original WebGL effects for that Lab session.

The shared renderer draws Fire Portal’s tracing spark and depth-writing opening and Verdant Gate’s assembled stone arch and moving wisps on both backends. Each can stand while the other builds or closes. The existing Linear Ext driver owns placement, recast, and collapse timing. The original effects remain available as fallbacks.

All ten Linear Ext effects and the nine Cinematic spells prepare on both shared backends. The shader bridge binds the authored stages to the shared scene and its linear depth texture for soft particles. The development Lab loads the [Naga translator](https://github.com/kekkon-nexus/naga-wasm) on demand for WGSL on WebGPU. WebGL 2 uses the GLSL stages directly. Cinematic retains its cast driver and target binding, including the ground openings for Abyssal Maw. The new node materials apply the reveal masks to the dragon, tome, and gyroscope and use Wildroot Reliquary’s curved root and leaf positions for the light and shadow passes. Use `spell-backend=webgl` to compare the two backends.


## Viewport and render resolution

The layout fills the browser viewport in windowed play and the display in optional fullscreen. Fullscreen applies to the document so the HUD and modal dialogs share the same display mode. Sunken Crucible, Briarfields, and the playable Spell Lab draw behind their controls. Each uses a centered heading and a 1.18× default zoom for combat silhouettes. The standalone benchmark keeps its canvas size and camera policy for comparisons. The [player-facing layout](../product-specs/campaign-mechanics.md#display-layout-and-fullscreen) describes the HUD and camera behavior.

The main world renderer and both Gen 2 banks share a **3,686,400-pixel drawing-buffer budget**. The 2560 × 1440 figure defines the pixel count. The buffer keeps the arena’s aspect ratio, including on ultrawide displays. Each renderer starts from the device pixel ratio, applies its own ceiling of 1.65 for the main renderer or 1.5 for Gen 2, and scales further as needed to stay within budget. This bounds the work associated with drawing a larger world view on a high-DPI display. The HUD uses the browser’s normal text and layout rendering.

The orthographic camera uses the arena’s CSS dimensions to set its projection. Cursor picking uses the input canvas’s CSS bounds. The drawing buffer can change with window size or display scaling while movement and casting continue to use that same screen-space mapping. [ArenaView](../../src/scene.ts) · [Pixel budget](../../src/render-resolution.ts)

Use [B14](../../ARCHITECTURE.md#browser-verification) to check fullscreen, HUD fit, cursor alignment, and canvas sizing. Recorded browser coverage and its limits are in the [viewport handoff](../exec-plans/completed/viewport-and-fullscreen.md).

## Implementation boundaries

| Boundary | Owners |
| --- | --- |
| Campaign rules and combat hit timing | [Game](../../src/game.ts), [AbilityBook](../../src/abilities.ts), and the class skill definitions |
| Actor poses, world art, camera, and picking | [ArenaView](../../src/scene.ts) and [character loading](../../src/characters.ts) |
| Lab effect timelines and practice hits | [Cinematic runtime](../../src/cinematic-vfx/runtime.js) and [Gen 2 runtime](../../src/gen2-vfx/runtime.js) |
| Gen 2 scene passes | [Marble and runes](../../src/gen2-vfx/world/Ground.js), [planar reflection](../../src/gen2-vfx/world/PlanarReflection.js), and [post-processing](../../src/gen2-vfx/postprocessing/PostProcessing.js) |

## Spell Lab VFX Editor

Open **VFX Editor** from the development Spell Lab. The spell picker includes the four Storm Dragon effects and all ten Gen 2 · Vol. 2 showcase spells. Select a spell, scrub or step its timeline in 1/60-second increments, or replay it with speed and loop controls.

Storm Dragon uses the arena’s WebGL canvas in a separate preview scene. Gen 2 · Vol. 2 uses its own instance of the bank renderer in the editor and steps its seeded effect simulation. The editor pauses the live encounter. The preview applies temporary appearance values and restores the bank settings, frame uniforms, and random state after drawing. Combat range, damage, and cooldowns use the existing game rules.

Storm Dragon keeps its shared appearance controls and adds controls for each effect’s visual layers. Astral Torrent exposes its core, outer glow, lightning arcs, and muzzle flash. Celestial Flight exposes its wake and sparks. Gravity Well exposes its vortex, boundary ring, center, and inward motes. Falling Star exposes its descent, star surface, impact ring, shockwave, flash, light, and debris. The settings affect the preview without changing the cast timing or hit geometry.

Gen 2 · Vol. 2 exposes the source fields for each spell’s shape, glow, and colors plus shared particle, lighting, post-processing, and camera controls. Save a named look in this browser, export one spell’s look as JSON, or import it back into the same spell. Storm Dragon exports its four looks as one version 2 file and imports version 1 files with defaults for the added controls. **Reset this spell** restores the preview defaults.

[Editor controls](../../src/vfx-editor.ts) · [Storm visuals](../../src/storm-dragon-view.ts) · [Preset format](../../src/storm-vfx-tuning.ts)

## Verification

Use [G5 and G6](../../ARCHITECTURE.md#do-not-regress) for facing-based cast and Lab isolation rules. Use [B4 and B5](../../ARCHITECTURE.md#browser-verification) for animation timing, bank switching, visual output, and both Gen 2 backends. The [execution plans index](../exec-plans/index.md) owns the current performance investigation.

[Cinematic source and asset credits](../../src/cinematic-vfx/ATTRIBUTION.md) · [Gen 2 source and asset credits](../../src/gen2-vfx/ATTRIBUTION.md)
