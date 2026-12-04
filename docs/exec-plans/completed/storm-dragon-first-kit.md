# Storm Dragon first kit

The first pass ships the four skills and Star Fragments in the [Storm Dragon spec](../../product-specs/storm-dragon.md). Codex verified the working tree based on `16f7aff` with Node 24 and Chrome 156 using SwiftShader.

| Acceptance criterion | Evidence |
| --- | --- |
| The dragon has Q/W/E/R and a visible fragment total. Quick Cast and click confirmation work. | Chrome cast all four skills in Sunken Crucible, confirmed Gravity Well from the hotbar, and checked the counter and Shift+R retry. A character created through campaign Save & Load received the kit, and Spell Lab kept its own bar. |
| Damage credits fragments, scaling applies to later casts, and a new dungeon resets the count. | G18 and G19 verified the beam lock, damage and per-target credit, increased flight distance, pull, stun, and fragment lifetime across rooms, new dungeons and checkpoint load. Chrome also checked a dungeon change. |
| Each spell has a distinct effect at the default play camera. | Codex inspected [Astral Torrent](/tmp/floodgate-storm-kit-beam.png), [Celestial Flight](/tmp/floodgate-storm-kit-flight.png), [Gravity Well](/tmp/floodgate-storm-kit-well.png), and Falling Star’s [descent](/tmp/floodgate-storm-kit-star.png) and [impact](/tmp/floodgate-storm-kit-impact.png). Chrome reported no console or shader errors. |
| Existing gameplay and the production bundle pass checks. | All 20 tests, TypeScript, the production build, and the diff check passed. Vite reported its existing bundle-size warning. |
