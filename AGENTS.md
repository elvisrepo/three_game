# Floodgate repository guide

- Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing any route, storage record, or gameplay flow. Use its entry-point map and verification references to trace the change beyond the entry file.
- Use the [design decisions](docs/design-docs/index.md) for rationale, [product specs](docs/product-specs/index.md) for player intent, and [execution plans](docs/exec-plans/index.md) for work in progress.
- Preserve the recorded architecture and do-not-regress rules. Bring structural trade-offs to the human owner before changing a boundary, persistence model, or renderer strategy. Record approved changes in the architecture document and update the affected checks in the same change.
- Run `npm test` for behavioural regressions and `npm run build` for the production bundle. Use the browser checks in the architecture document for UI, storage, or renderer changes.

## Definition of Done

Agree on task-specific acceptance criteria before implementation. Use the criteria to describe observable behaviour and the applicable environment. Use this checklist as the shared quality bar.

- Verify each acceptance criterion with an assertion, a reproducible runtime check, or a recorded inspection. Choose verification based on the change and its risk.
- Run applicable tests and static checks. Review the delivered diff against the agreed scope and update any affected docs.
- Record the check, result, delivered revision or working-tree state, and relevant environment in the execution plan or handoff. Link supporting output where practical and identify the reviewer when the check relies on human judgment. Re-run affected checks after changes that could invalidate the evidence.
- Keep required failures, skips, and unavailable checks visible. An open required check keeps the task incomplete or blocked. A change to the agreed completion bar requires the owner’s explicit agreement and a record of the reason, remaining risk, and when to revisit it.
