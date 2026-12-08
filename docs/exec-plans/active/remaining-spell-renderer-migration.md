# Remaining Spell Lab renderer migration

Baseline `5720784`. The eight remaining Linear Ext effects and nine Cinematic spells used the primary arena's original WebGL effects. The user approved continuing the migration. Preserve the existing cast timelines, targets, cleanup, and standard Training Yard tiles.

| Criterion | Reproducible check |
| --- | --- |
| All remaining spells have a shared WebGL 2 path | Open each bank with `spell-backend=webgl` and verify the shared runtime prepares all ten Linear Ext and nine Cinematic IDs without falling back. |
| Overlaps and reset work | Overlap standing gates and distinct self-buffs. Cancel one buff independently, cast alongside an enemy effect, and reset the encounter. Confirm a Cinematic spell plays against a selected target and is cleared on reset. |
| Existing backend and game behavior are preserved | Keep the prior WebGL path for these effects in WebGPU sessions. Run behavioral tests, type checking, production build, and the diff check. |

## Verification

Checked the working tree based on `5720784` using the Vite development server and headless Chrome with SwiftShader and WebGPU disabled.

- Opened Linear Ext and Cinematic with `spell-backend=webgl`. All ten Linear Ext effects and nine Cinematic effects prepared on the shared WebGL 2 renderer.
- Cast both gates and two self-buffs, toggled Electric Boost off while Fire Boost stayed active, and reset the encounter. Cast Abyssal Maw at a selected enemy and confirmed reset cleared the Cinematic effect.
- In Test Loadout, confirmed a player Fire Portal, a hostile Pyre Crown, and a player Abyssal Maw could be active on the same shared canvas. The browser reported no console errors in that run.
- `npm test` passed all 35 tests. TypeScript checking, the production build, and `git diff --check` passed. The production build reported its bundle size warning.

## WebGPU and material pass

The WebGPU and material pass starts from `bd666c2`. Both remaining banks now attempt to prepare on the active shared backend. For WebGPU, the lab translates the authored shader stages to WGSL and binds them to the same scene and effect uniforms used on WebGL 2. Preparation checks GPU validation errors and keeps the fallback if a device rejects an effect. The shader translator loads on demand in the development lab.

| Criterion | Reproducible check |
| --- | --- |
| Both banks prepare on shared WebGPU | Open Cinematic and Linear Ext on WebGPU. Confirm all nine and ten effects respectively are prepared by the shared runtime and no GPU validation error or fallback occurs. |
| Shared WebGL 2 remains available | Repeat with `spell-backend=webgl`, play a cast, and reset. |
| Materials and shadows follow the casts | Inspect the Earthen Spire and Tidewrought Ring surfaces and the materialisation of the dragon, tome, and gyroscope. Compare Wildroot Reliquary at the same camera position on both backends. Check that the effect is visible, the yard stays lit, and the shadow pass uses the root placement node. |

The new materials restore the stone strata, crystal glow, chain runes, and creature and prop reveals. Wildroot Reliquary uses the same authored curve placement in its visible geometry and shadow pass. Some legacy finishing details still differ, including the ragdoll tear shading and the self-buff sheen on the character model.

During the Wildroot check, WebGL 2 produced a black frame while the cast was active. The shader bridge had bound Three.js RGB colors as XYZ vectors. After correcting the bindings, Chrome captures on both backends show the sigil and growing roots while keeping the yard visible.

### Verification after the WebGPU port

Verified the working tree based on `bd666c2` in headless Chrome on Linux against Vite. The check selected the WebGPU and WebGL 2 backends in separate sessions and monitored GPU diagnostics during spell preparation and live casts.

- All ten Linear Ext effects and nine Cinematic spells prepared on both shared backends without falling back. Fire Portal, Verdant Gate, Electric Boost, and Fire Boost overlapped, one boost toggled off independently, and reset cleared the effects.
- In WebGPU Test Loadout, the player's Fire Portal and Abyssal Maw and an enemy's Pyre Crown played together on the same canvas.
- Compared WebGPU and WebGL 2 frame captures of Wildroot Reliquary at the same camera position. Confirmed the rendered roots and sigil were visible and that the shadow pass used the authored root position node on both backends.
- All 35 tests passed, along with TypeScript, the production build, and the diff check. The build reported its existing bundle size warning. The Lab shader translator was absent from the production output.
