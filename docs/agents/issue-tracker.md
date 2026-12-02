# Issue tracker

Floodgate uses local Markdown. Keep specs and tickets in `.scratch/<feature-slug>/`, one directory per feature.

- Save the spec as `spec.md` in the feature directory.
- Save each implementation ticket in `issues/<NN>-<slug>.md` within its feature directory. Number tickets from `01` in dependency order.
- Use `Blocked by` to list prerequisite tickets by number and `Status` to track progress. New implementation tickets use `ready-for-agent`. Treat a ticket as unblocked when its prerequisites are complete.
- Append discussion under a `## Comments` heading in the relevant file.

When a skill asks to publish a spec or ticket, write it at the corresponding path and create the parent directory as needed. When a skill asks to fetch a ticket, read the referenced file. Resolve bare ticket numbers within the current feature directory.

Keep execution plans and verification evidence in the [execution plans](../exec-plans/index.md).
