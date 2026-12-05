# Spell Lab character picker

The development Spell Lab toolbar can switch between Warrior, Mage, Archer, Storm Dragon, and copies of saved characters. The same options are available from Test Loadout. A swap restarts combat in place with the chosen model, kit, and starting resources. It keeps the current bank or equipped test spells, the custom enemy lineup, and warmed effects. The URL restores the choice on reload. The campaign keeps its own save state.

## Verification

Checked the working tree based on `0baf317` in headless Chrome on Linux using software WebGL 2.

- Switched through all four presets. Verified the Storm Dragon model and kit, Warrior health reset, the same arena canvas, and a one-enemy custom lineup throughout.
- Applied a character and Frost Lance through Test Loadout, then swapped again from the toolbar. The spell stayed equipped and the URL reflected both selections.
- Copied a browser-local Warrior, confirmed the campaign Continue snapshot stayed identical, and reloaded to the same Lab character. Verified that the picker is hidden in the campaign and in the production preview.
- All 32 tests, the TypeScript check, the production build, and the diff check passed.
