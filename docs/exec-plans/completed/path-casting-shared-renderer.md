# Path Casting renderer migration

Fire Trail, Water Surge, and Fault Line now draw through the shared Spell Lab renderer. Their existing spell drivers still own travel, impact, and cleanup. Standalone Path Casting uses the normal Training Yard and the bank's bloom without color grading. Combat, Path Casting, and the live Gen 2 banks can share the same canvas.

The loader previews travel and impact before revealing the bank. Idle Path Casting effects and their light pool stay hidden. Reset clears the stage and pending effects. A shared setup failure releases its Path Casting stage and uses the original WebGL path for that Lab session. When an effect still needs the legacy world renderer, the transparent shared layer limits refraction to shared effects.

## Verification

Codex verified the working tree based on `a189b20` using headless Chrome on Linux with software WebGL 2 and WebGPU. A 500 HP target remained at 500 until impact, then reached 448 after Fire Trail, 454 after Water Surge, and 440 after Fault Line. Each spell dealt damage once, overlapped Frost Lance on the same canvas, and cleaned up on expiry. A Test Loadout check prepared Fire Trail on demand, cancelled a mouse drag with Escape, cast on the second drag, and cleared the shared effects on reset.

An injected exception during the shared depth draw restored the scene's material override and removed the abandoned Path Casting stage. All three spells then completed through the original WebGL path with the same damage and timing. Hardware frame timings remain unmeasured.

All 32 automated tests, TypeScript, the production build, the development Lab build, and the diff check passed.

## Lab Catalog enemy casts

Lab Catalog prepares assigned Path Casting spells before spawning. Enemies warn a destination before firing the authored effect along a straight route. The hit resolves once at visual impact through the enemy’s damage settings. Playback pools effects by spell and tracks live casts individually so enemies and the player can cast the same spell together.

Codex verified the Lab Catalog fix in the working tree based on `a189b20` using Linux Chrome with software WebGL 2, WebGPU, and the legacy fallback after a simulated shared setup failure. Two spawned enemies drew all three spells. Both enemies and the player drew three separate Fire Trails at once. Encounter reset cleared their casts. The automated enemy-spell check verified damage scaling and a single hit at visual impact. All 32 tests, TypeScript, the production and developer Lab builds, and the diff check passed.
