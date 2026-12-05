# Cinder Fall renderer migration

Cinder Fall uses the shared Spell Lab renderer with Frost Lance, Storm Lance, and both Gen 2 banks. It keeps its flight arc, debris, smoke, local light, and lingering crater. AbilityBook still deals 40 damage on impact and 7 per later pulse. The Combat loader warms each visual phase. The legacy effect remains available if shared preparation fails.

The benchmark adds solo Cinder Fall and Cinder Fall with both lances. The solo row includes the flight and the first half-second after impact. The overlap row fires both lances about 0.1 seconds before the meteor lands and times playback from there. The owner’s previous Radeon 780M run at 1635 × 682 showed a 16.8 ms slowest frame across each of the three Frost Lance and Storm Lance overlaps. The owner’s Cinder Fall run at that size measured a 16.8 ms maximum frame time on all three solo casts. The first three-spell overlap took 390.6 ms to submit and had a 366.9 ms slowest frame. The later two overlaps each topped out at 16.8 ms.

## Verification

Checked the working tree based on `0885799` in headless Chrome on Linux.

- Software WebGL 2 and WebGPU both showed the meteor before impact, debris and crater after impact, and the crater after the debris cleared. Browser readback confirmed visible effect pixels and stable color on sampled tiles away from the impact. A target remained at 500 health in flight, dropped to 460 at impact, and reached 453 on the first pulse. The effect cleared at expiry.
- On WebGL 2, the six-scenario benchmark verified a visible crater while both lances drew through the shared canvas. All 18 per-cast results matched the aggregate rows. Resize cancellation and original Lab tab isolation passed.
- Lab Catalog warmed Cinder Fall for a hostile caster. Player and hostile meteors rendered independently. A simulated startup failure used the legacy fallback.
- All 32 tests, the TypeScript check, the production build, and the diff check passed.

## Two-light warm-up

The Combat loader warms the shared Storm Lance and Cinder Fall lights together once after both spells are available. It draws the flight and impact phases using preview casts and waits for the main WebGL draw work during loading. The three-spell benchmark row measures this warm-up separately so it can be compared against the earlier hardware run. On the owner’s Radeon 780M at 1635 × 682, the warm-up took 59.7 ms. The first overlap submitted in 34.1 ms and every overlap stayed at or below 16.8 ms per playback frame.

Checked the working tree based on `0885799` in headless Chrome on Linux. The six benchmark rows completed on SwiftShader WebGL 2 and both warm-up draws had two active lights. The crater appeared in the impact draw. Direct Combat entry on software WebGL 2 and WebGPU left no active preview casts, spent cooldowns, or extra enemies. First use through Test Loadout warmed the combination once while preserving an existing Storm Lance instance and its age. All 32 tests, the TypeScript check, the production build, and the diff check passed.
