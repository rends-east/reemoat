---
paths:
  - src/nickname.ts
  - src/registry.ts
  - src/peers/hub.ts
  - src/peers/envelope.ts
  - packages/web/scripts/webcheck.nicknames-and-mentions.ts
---

# Nicknames, and what `@` names

**The title says what a session is about** (first message, or a person's rename) and
leads the header. **The nickname is its address** — `mira`, what follows `@`
and what agents call it — drawn as `@mira` (the session page's title when there is none).
Q3.677.

## What a nickname is (Q2.245)

- **One shape, in `src/nickname.ts`**: lowercase latin, digits, single hyphens, a letter first,
  2–32 characters. **No underscore, ever**: `PeerHub.resolve` reads one as a session id. Every
  daemon's `isPeerName` accepts the shape.
- **One per machine, over every row held, ended ones included**, by reservation:
  `reserveNickname` runs synchronously at the top of `create`, before the capacity check,
  the create token and `createWorkspace`, released in a `finally`. No UNIQUE index (`put`
  swallows errors).
- **Always present**: an unnamed create takes `pickNickname`; `restore()` names older rows
  synchronously, oldest first (the older duplicate keeps its name). Never cleared; `/meta`
  refuses `null`.
- **`config` is reserved** for the board's config agent (`BOARD_AGENT_NICKNAME`, Q2.270):
  `409 nickname_reserved` to any other create or rename, never picked, and renamed at
  `restore()` on a row that took it before.
- **It is the peer name** (`nameOf`); nothing derives a name from the title. `peerName`
  stays in `envelope.ts` for older daemons' slugs.

## What the agent gets (Q2.246)

The text as typed, then `mentionNote`'s second block, `<session-mentions>`, on the
person's prompt route only: each matched session's address, title, harness, folder,
machine, and `send_message to="…"` only where this agent holds the tools.

- **Never waits on the network**: another machine comes from `remoteSettled` (the last
  successful listing; a failure clears it), never `remoteListings`.
- None for a slash command, an envelope or a plugin. `session-mentions` is in
  `IMITATED_TAG`, so `defuse` breaks a forged one.
- **Never in `text`** (the echo, the derived title and `/clear` all compare it): the note
  rides with attachments, and the `prompt` event records `mentions`.
- No status: a queued message is delivered long after it was described.
- Same switches as `list_agents` (Q2.244): nothing where machine or conversation is off
  (`callRefusal`), another machine only while not isolated (`reachesOthers`).

## The `@` listing (Q3.678)

`GET /sessions/:id/mentions` is `list_agents`' listing minus this session. **`session:write`,
not read**: it names other machines.

## Not built (Q7.153)

Renaming a nickname, mentions from agents or plugins, a mention chip in the bubble, one
nickname per account, a plugin API rung.
