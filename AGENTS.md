# Floodgate repository guide

- Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing any route, storage record, or gameplay flow. Use its entry-point map and verification references to trace the change beyond the entry file.
- Preserve the recorded architecture and do-not-regress rules. Bring structural trade-offs to the human owner before changing a boundary, persistence model, or renderer strategy. Record approved changes in the architecture document and update the affected checks in the same change.
- Run `npm test` for behavioural regressions and `npm run build` for the production bundle. Use the browser checks in the architecture document for UI, storage, or renderer changes.
