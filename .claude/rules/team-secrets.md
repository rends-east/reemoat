---
paths:
  - packages/team/src/secrets.ts
  - packages/team/src/outside.ts
  - packages/team/src/gitoutside.ts
  - packages/team/src/servers.ts
  - packages/team/src/gateway.ts
  - packages/team/src/accounts.ts
  - packages/team/src/oauth.ts
  - packages/team/src/mcpauth.ts
  - packages/team/src/hooks.ts
  - packages/team/src/gitapp.ts
  - packages/team/src/gitkeys.ts
  - packages/team/src/githooks.ts
  - packages/team/src/messengers/**
---

## Secrets and the outside world

**The vault binds a secret to workspace, owner id and field** as additional data. Moving a sealed value to another row or
field makes it unopenable, which is intended. A new kind of secret gets its own `SecretField`.

**Without `REEMOAT_TEAM_SECRET_KEY` agents' env and arguments are stored plain.** Apps, tool server addresses, headers
and env, code host tokens and bots are refused instead (`requireKey`, `vault.keyed`). A new credential refuses too. A
webhook's signing secret is sealed under its trigger's id, with its last four in a column so listing opens nothing; one
that cannot be opened refuses the delivery. The address key, and a command tool server's arguments, are stored plain.

**Unopenable says nothing.** A parser's or cipher's message can quote the plain text, so `Vault.open` throws its own.
The same holds for logs, refusals and lists: no value, code, state or token in any of them.

**Every fetch of an address a person gave goes through `Outside`** (or `GitOutside`, which adds the
list of `REEMOAT_TEAM_GIT_ALLOW` and the one an admin of the server keeps on the page). It resolves and checks the address, refuses private ones and this server's own, and checks
each redirect anew. A request that carries a secret follows no redirect. Never use `fetch` for such an address.

**Calls to remote tool servers and apps are made by the server**, through `gateway.ts`, for a run only. The agent is given
no address or token of theirs. A command server is the exception: the machine runs it and gets its env.

**Webhooks are checked before they act.** An autopilot's address holds its key and, where a secret is set, needs
`x-hub-signature-256` over the raw bytes. A code host's needs its provider's signature (`githooks.ts`). Compare with
`timingSafeEqual`. Unknown keys and bad signatures count against the sender's address.

**Somebody else's change to what an agent is given waits for the machine owner's acceptance.** The skill or server has a
content number; the link holds the accepted one. Only the owner accepts, and only the current number.

**Messengers are dialled out to; nothing receives their webhooks.** One server per database holds the connections, by an
advisory lock, so a second instance does not answer twice.

**A program's token opens `/mcp` only.** `rma_`, `rmr_` and `rmc_` values are refused on the API routes; what a tool does
goes back through the same routes marked as that person, and saying yes needs a session, not a personal key.

**A run's GitHub key** (`gitkeys.ts`) is minted with its repositories and permissions both named, never the cached reading
token, and lives in memory only: no row, log, event, error or answer to a person holds it. A sweep ends it when the run, the
installation or the choice of the App goes.

## Easy to undo by accident

- `post` in `messengers/lark.ts` refuses a topic with no `replyTo`; do not send it as a new message instead, which would show the answer to the whole group.
- `answerCommand` in `messengers/slack.ts` throws once its `response_url` expired; never fall back to a channel message, or a private answer is said to everyone.
