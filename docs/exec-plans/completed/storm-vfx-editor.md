# Storm Dragon VFX Editor

The approved first pass adds a development Spell Lab editor for the four Storm Dragon effects, with frame-accurate playback, live appearance controls, and JSON presets. The [rendering notes](../../design-docs/rendering-and-vfx.md#spell-lab-vfx-editor) describe its scope.

Codex verified the working tree based on `0291833` with Node 24 and Chrome 156 using SwiftShader.

| Acceptance criterion | Evidence |
| --- | --- |
| Play, replay, set speed, scrub and step through the effect. | Chrome advanced flight at half speed and verified that a frame of Falling Star was pixel-identical after stepping away and back. |
| Edit the look live while the preview is paused. | Chrome compared Falling Star frames after independent changes to color, scale, glow, and particle intensity. The [editor screenshot](/tmp/floodgate-vfx-editor.png) shows a tuned impact. The preview also stayed visible on the narrow layout. |
| Export, import, and reset looks. | Chrome downloaded the edited JSON, imported it after restoring defaults, and rejected invalid JSON without changing the selected look. The automated preset test covers valid round trips and invalid values. |
| Preserve the live encounter and restrict the editor to development Spell Lab. | Chrome checked that the saved encounter snapshot stayed the same while editing, that closing restored the main canvas and focus, and that the entry was hidden in the campaign and production preview. |
| Repository checks pass. | All 21 tests, TypeScript, the production build, and the diff check passed. Vite emitted its existing chunk-size warning. |
## Spell-specific Storm Dragon controls

The working tree based on `6c9548c` adds grouped controls for the individual visual layers of all four spells. Codex inspected the [Falling Star editor preview](/tmp/floodgate-storm-layer-editor.png) using Chrome 156 with SwiftShader. Chrome checked that each of the 45 new controls changes the paused preview and that reset restores the baseline frame for each spell. A version 1 preset kept its original appearance controls and loaded defaults for the added fields. The automated preset test also verified version 2 round trips and rejected invalid detail values. All 22 tests, TypeScript, the production build, and the diff check passed. Vite reported its existing chunk-size warning.
