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

## Remaining work

The WebGPU port remains open. The authored GLSL executes on the shared WebGL 2 backend. WebGPU sessions use the prior effect path for these spells. A native WebGPU path needs node material ports and visual verification on a WebGPU device.

The shared path uses standard shading for some meshes with legacy material patches and skips shadow casting for adapted raw shader meshes. Review those details against the original effects on hardware when porting the materials.
