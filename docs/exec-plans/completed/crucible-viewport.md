# Sunken Crucible viewport and camera

Prototype an edge-to-edge viewport in Sunken Crucible. Keep the status, combat skills, and menu actions available over the world. The camera looks along the bridge and starts at 1.18× zoom with its own zoom setting. Use the new framing to judge silhouette size before changing the models. The existing drawing-buffer budget applies to the larger canvas.

Verify that the arena covers the window, the HUD fits at desktop and laptop widths, right-click movement and Quick Cast use the new viewport coordinates, the entrance and bridge read clearly, and leaving the Crucible restores the city layout.

## Verification

Checked the working tree based on `7286e4c` in headless Chrome with software WebGL 2. The canvas matched the viewport at 1600 × 900, 960 × 650, 1920 × 780, and 480 × 700. At 1920 × 780 with 2× display scaling, the drawing buffer was 3012 × 1223, within the existing pixel budget. The desktop entrance, bridge, and Veyr screenshots showed the centered bridge, visible player and nearby threats, and the boss beam telegraph. Browser pointer events moved the player across the bridge and cast Gravity Well at the cursor. The attack guide opened, the return portal restored the city layout and its zoom, and Settings opened in fullscreen. All 32 tests, the TypeScript check, the production build, and the diff check passed.

## Briarfields and Spell Lab rollout

Briarfields and the playable Spell Lab now use the same viewport layout, centered camera, and 1.18× default zoom. The Briarfields camera follows the route between camps, and the Lab can scroll its spell bank horizontally at narrower widths. The standalone renderer benchmark keeps its framing for comparisons.

Checked the working tree based on `590c707` in headless Chrome with software WebGL 2. Briarfields filled the 1440 × 850 viewport, followed the player north, hid its return label offscreen, and restored the city layout and zoom on return. Spell Lab filled 1440 × 850, 960 × 650 at 2× display scaling, and 480 × 700. The Lab maintained canvas hit testing, cast from the Combat bank, opened Test Loadout, and removed a spell from the overlay. A live Prism Cathedral cast used the shared canvas, and both buffers matched after resizing to 1000 × 660. The benchmark opened with its separate layout. All 32 tests, the TypeScript check, the production build, and the diff check passed.
