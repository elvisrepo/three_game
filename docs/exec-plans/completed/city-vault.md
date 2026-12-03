# City Vault

Baseline is the browser campaign at `2c4fe42` with origin-scoped checkpoints and no shared gear. The owner approved a shared city vault, persistent character identities, and transfers that survive loading an older checkpoint.

## Acceptance checks

- Open the City Vault in the desktop browser campaign. Deposit unequipped gear, switch to an independent character, withdraw it, and equip it where eligible.
- Preserve gear across reloads, room retries, named checkpoint loads, and competing deposit requests. Reject deposits of equipped copies. Keep previously collected boss rewards from paying out again on an older checkpoint.
- Preserve existing checkpoint loading, export and import, and class promotion. Keep the vault out of Spell Lab and outside Floodgate City.
- Run the architecture suite, TypeScript, production build, and the scoped browser checks. Record results and working-tree revision.

## Verification

Verified on the working tree based on `2c4fe42`, with Node 24.19.0 and Chrome 156.0.8078.47 using SwiftShader in a disposable local browser profile. Codex ran the browser assertions.

| Check | Result |
| --- | --- |
| City access and cross-character play | Passed. An equipped bow could not be deposited. An unequipped armor drop moved to the vault, then to a new Novice and into their armor slot. |
| Durability and concurrent requests | Passed. Ownership survived reload and retry. An older legacy checkpoint with different inventory retained the same character ID and did not restore deposited gear or a claimed reward. Competing withdrawals of the last copy succeeded once. |
| Save compatibility and isolation | Passed. Tested the IndexedDB v1 migration, roster switching, checkpoint export and reimport, and absence of the vault in Briarfields and Spell Lab. |
| Repository checks | Passed. Nine tests, TypeScript, production build, Structurizr v2 validation, and `git diff --check`. Vite reported its chunk-size warning. |

The [browser check](/tmp/floodgate-vault-browser.mjs) ran against the local dev server on port 5173. The [campaign spec](../../product-specs/campaign-mechanics.md) records the player-facing decisions.
