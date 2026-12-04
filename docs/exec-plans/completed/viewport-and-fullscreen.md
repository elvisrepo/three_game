# Viewport and fullscreen

The approved layout fills the browser by default, offers fullscreen on demand, and gives the 3D drawing buffer a separate pixel budget.

Codex verified the working tree based on `f066099` with Node 24 and disposable Chrome 156 using SwiftShader.

| Acceptance criterion | Evidence |
| --- | --- |
| The game fills the available browser area and keeps the HUD visible. | Chrome checked 1024 × 600, 1920 × 1080, 3440 × 1440, 1440 × 900 at 2× display scaling, and 390 × 844. Codex inspected the [ultrawide layout](/tmp/floodgate-viewport-ultrawide.png) with the centered skill bar. |
| Fullscreen shows the game and its dialogs, then restores windowed play. | A browser click entered fullscreen, Settings opened in the fullscreen document, and the toggle returned to windowed play. |
| Quick Cast stays aligned after resizing. | Browser pointer and keyboard input placed the Mage’s Frost Field at the selected world coordinates after resizing to 1024 × 600 and 1920 × 1080. |
| The drawing buffer stays within budget and updates with display scaling. | Chrome checked the main canvas at wide and high-DPI sizes and after changing only display scaling. A separate check initialized the Gen 2 WebGL 2 renderer and confirmed its visible canvas stayed aligned with the input canvas after resize. WebGPU was outside this run. |
| Project checks pass. | All 18 tests, TypeScript, the production build, and the diff check passed. Vite reported its existing chunk-size warning. |
