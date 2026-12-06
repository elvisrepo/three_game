# Fire Portal renderer migration

Fire Portal is the first Linear Ext spell on the shared live renderer. Its TSL materials keep the tracing spark, glowing ring, and depth-writing opening. The existing ability driver still controls where it opens, how long it stands, and how the old portal closes when replaced. The original WebGL materials remain available if shared preparation fails.

Opening Linear Ext prepares Fire Portal on the shared renderer and the other nine effects on their existing path. Fire Portal can overlap Combat effects and the legacy Linear Ext effects. The benchmark includes a Fire Portal row covering the first 1.5 seconds of playback.

## Verification

Codex verified the working tree based on `a55ef07` in Linux Chrome using software WebGL 2 and WebGPU. The portal opened, stood beyond its cooldown, overlapped Frost Lance, and moved to a new location on recast as the original closed. Restart cleared the shared stage. A Test Loadout check prepared Fire Portal on demand and cleared it on switching back to Combat. The WebGL 2 run counted live spark particles while the ring and opening were visible. Electric Boost and Magic Boost stayed active together, and toggling one left the other active. A simulated shared setup failure used the original Fire Portal effect.

The full software WebGL 2 benchmark completed 16 scenarios and 48 per-cast rows. Fire Portal reported shared preparation and three completed casts. Hardware performance is still unmeasured. All 32 tests, TypeScript, both builds, and the diff check passed.

Nine Linear Ext effects still need their shared-renderer ports. These include Pyre Crown, Kraken Crown, Electrical Sphere, Earthen Spire, Verdant Gate, Tidewrought Ring, Electric Boost, Magic Boost, and Fire Boost.
