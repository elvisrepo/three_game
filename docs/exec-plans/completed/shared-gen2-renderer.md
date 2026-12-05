# Shared live Gen 2 renderer

The owner approved the first step toward one renderer for every Spell Lab bank. This step combines the two Gen 2 banks on one live Three.js renderer, canvas, camera, yard, and post-processing pipeline. The main WebGL renderer and the isolated VFX Editor remain separate during this step.

- Both Gen 2 banks open from their normal entry points, share one live canvas, and use the standard Training Yard tiles.
- Test Loadout and Lab Catalog can overlap player and enemy casts from both Gen 2 banks. Each cast keeps its authored timeline and hit handling. Restart clears both banks.
- Preserve the browser-selected WebGPU and WebGL 2 paths. Leave the regular WebGL combat effects visible when they overlap the shared Gen 2 output.
- Verify with the repository tests, production build, and a browser check on both backends.

## Verification

Verified the working tree based on `0baf317` in Chrome 156 on Linux. The existing C4 Gen 2 Lab component continues to own one live canvas. Component relationships and deployment topology remain as modeled.

| Check | Result |
| --- | --- |
| Direct Volume 2 entry and full-bank switch to Gen 2 on WebGL 2 | Passed. The same canvas remained visible, and the VFX Editor opened and closed. |
| Both Gen 2 banks overlapping in Test Loadout | Passed on WebGL 2 and software WebGPU. One renderer, camera, world, reflection pass, and post-processing pipeline were shared. Each bank read the appropriate depth texture from the same target. |
| Mixed Gen 2 and Combat effects, and encounter restart | Passed on both tested backends. Canvas readback confirmed visible effect pixels and transparent background pixels in the combined Gen 2 layer. Restart cleared both banks. |
| `npm test`, `tsc --noEmit`, `npm run build`, and `git diff --check` | Passed. All 32 tests passed. The production build excluded Gen 2 runtime chunks and assets. |
