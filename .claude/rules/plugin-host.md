---
paths:
  - src/plugins/host.ts
  - src/plugins/runtime.ts
---

## The plugin host: easy to undo by accident

- `PluginHost.install` asks `records.has`, not `live`, for an existing row: an unreadable row is not in `live` and rollback would drop its data.
- A `passive` (read-scoped) caller of `ensureStarted` may join a start but not originate one, or reads spend the plugin's restart budget.
- `LivePlugin.drain` delivers hooks one at a time on purpose; in parallel, a plugin's handlers race on its own store and lose writes.
- `PluginRuntime.stop` must always settle (deadline race, `close` and spawn error finish too): a hang holds the single install slot for ever.
