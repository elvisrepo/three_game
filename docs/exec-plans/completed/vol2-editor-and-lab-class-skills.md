# Gen 2 · Vol. 2 editor and Lab class skills

Codex verified the working tree based on `aa9ef7d` with Node 24 and Chrome 156 using SwiftShader.

| Acceptance criterion | Evidence |
| --- | --- |
| Each Vol. 2 spell is selectable and renders its own effect at the timeline position. | Chrome captured ten distinct previews. The [Ink Kraken screenshot](/tmp/floodgate-vol2-editor.png) shows the edited tentacle scale and grouped controls. |
| Tuning takes effect during a pause, and seeking reconstructs the cast. | Ink Kraken changed when its tentacle scale changed. Chrome reproduced the tuned frame after stepping forward and back, and the live value in the bank settings stayed at its original value. |
| A named look can be saved, reset and restored. | Chrome saved a named Ink Kraken look, reset the active look and loaded the preset back. |
| The Lab exposes the character’s class kit alongside its showcase spells. | Chrome cast Storm Dragon’s Q and Warrior’s Q, checked mana and the Lab-only save boundary, and verified the renderer returned to the Gen 2 arena after Astral Torrent when the bank was idle. The simulation test covers unlocked Mage skills, showcase casting, and Lab reset behavior. |
| Project checks pass. | All 22 tests, TypeScript, the production build, and the diff check passed. Vite reported its existing chunk-size warning. |
