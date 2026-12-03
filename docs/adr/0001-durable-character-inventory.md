# Keep character gear outside checkpoint rollback

A named checkpoint restores campaign progress. Gear belongs to the character, so a vault transfer updates the backpack and City Vault in the same IndexedDB transaction. Claim receipts keep a restored boss reward from paying out again after its item has moved.

Legacy saves carry class and progress. The migration groups their checkpoints by class and takes the backpack from Continue or that class’s newest named checkpoint. Every character created through Save & Load has its own durable identity.
