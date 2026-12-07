# Verdant Gate renderer migration

Verdant Gate is the second Linear Ext spell on the shared renderer. The original driver raises the stone courses, seats the keystone, and opens the aperture. The TSL port keeps the mossy stone, moving green wisps, and optional halo. The gate's placement, persistence, and collapse use the original timing. Fire Portal can remain open while Verdant Gate is replaced.

The benchmark includes a solo Verdant Gate and a simultaneous Fire Portal on the other side of the yard. The 3.25-second windows cover assembly and aperture opening.

## Verification

Codex checked the working tree based on `ce03531` on Linux in headless Chrome with software WebGL 2 and WebGPU. Both backends drew the instanced stone groups and the aperture, kept Fire Portal open during Verdant Gate's replacement, and drew both alongside Electric Boost. Reset cleared the effects. Test Loadout prepared and opened Verdant Gate and cleared it on a bank switch. A simulated Verdant Gate setup failure drew its legacy effect while Fire Portal continued on the shared renderer.

All 32 automated tests, TypeScript, both builds, and the diff check passed.

The full 18-row software run reached the third cast of the last row before the test harness timed out. A focused rerun of the Fire Portal and both Verdant Gate rows completed all nine casts on SwiftShader WebGL 2 and matched the per-cast sample totals. Hardware timings remain pending.

## Lab Catalog

Fire Portal and Verdant Gate prepare before enemies spawn and use their authored effects on either rendering path. A recast only replaces the same caster’s own portal. Hostile portal practice damage still resolves at warning release and respects the enemy’s damage setting.

Codex verified the Lab Catalog fix in the working tree based on `ce03531` in Linux headless Chrome. Two enemies and the player kept three independent Fire Portals open. Both enemy Verdant Gates drew their stone groups and apertures on WebGL 2, WebGPU, and the original WebGL renderer after an injected setup failure. Reset cleared both render paths. All 32 tests, TypeScript, both builds, and the diff check passed.
