# Spell Lab enemy builds

Baseline `15839d0` with the existing cursor and hitbox controls in the working tree.

- Spawn an entire group in a single action with custom HP, flat armor, outgoing damage, and optional native attacks. Preserve the yard capacity and single-boss rule. Restarting recreates the same builds.
- Assign and remove any spell from the six Spell Lab banks. Enemies aim at the player, warn before casting, and respect range, cover and cooldowns. Combat spells use their combat rules. Showcase spells use hostile practice effects that can run alongside any player bank.
- Keep test enemies and their builds within the current Lab session. Verify campaign isolation, batch validation, real combat outcomes, and browser controls.

## Verification

Verified the working tree based on `15839d0` in Node 24.19.0 and Chrome 156 on Linux. Complete as of 2026-12-05.

| Criterion | Check | Result |
| --- | --- | --- |
| Custom groups and combat | `npm test` exercises atomic batches, boss and capacity limits, armor, restarts, and all 48 hostile spells. | 31 passed |
| Lab controls and spell damage | Chrome exercised the bank filter, spell assignment and removal, three customized Gate Guards, Frost Lance and Ink Kraken damage, restart, and session reset. | Passed |
| Existing catalog controls and isolation | Chrome verified Veyr and gear previews, live hitboxes, zoom, gear restrictions, Tide Ward, campaign save isolation, and the hidden production catalog. | Passed |
| Static and production | `tsc --noEmit`, `git diff --check`, and `npm run build`. | Passed |
