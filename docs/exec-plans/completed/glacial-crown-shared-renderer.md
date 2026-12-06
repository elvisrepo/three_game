# Glacial Crown renderer migration

Glacial Crown completes the six-spell Combat bank migration to the shared Spell Lab renderer. Its two TSL materials use the existing ice disc, instanced blades, reflection probe, and eruption and fade timing. Its frost light stays at the cast location when the shared renderer lends it to the Training Yard. The original GLSL materials remain available as the fallback.

The benchmark adds solo Glacial Crown and Glacial Crown alongside Voltaic Snare. Both rows sample the first 1.2 seconds. Loading previews the overlap when both effects are available. The benchmark reports the overlap work in its Prepare column.

## Verification

Codex checked the working tree based on `9882849` on Linux in headless Chrome with SwiftShader WebGL 2 and WebGPU. Both backends drew the ice sheet and blades, kept both fields active during the Snare overlap, preserved the light's world position while drawing the yard, and cleared the Crown on expiry and reset. A target at the center kept 500 HP. It took one 31-damage hit with a 2.8-second slow after moving onto the rim. WebGL 2 also showed simultaneous player and hostile crowns with independent effect groups. A simulated shared preparation failure drew the original GLSL effect.

The first Crown-plus-Snare draw linked three WebGL shader programs before the overlap warm-up and zero after. The final software WebGL 2 benchmark completed all 12 scenarios and 36 per-cast rows. Both Crown scenarios recorded playback samples, and the overlap row reported its preparation time separately. Radeon 780M timings for the new scenarios are pending.

All 32 automated tests, TypeScript, the production build, the developer Lab build, and the diff check passed.
