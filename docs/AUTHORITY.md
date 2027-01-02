# The Authority

One service holds *who somebody is and what they may reach*. The others hold *the work*. This document is that division,
what each side owns, and what stops the line moving by accident.

The service is `packages/control-plane`, which the other documents also call the identity server. The team server is
[TEAM.md](TEAM.md).

## Who holds what

| | The Authority | The team server | A machine's daemon |
|---|---|---|---|
| Accounts, passwords, second factors, sign-ins, API keys | yes | | |
| Machines, enrollment, ownership, grants | yes | | |
| The Ed25519 key that signs every token | yes | | |
| Workspaces, tasks, chats, documents, the queue of runs | | yes | |
| Agents and their CLIs, worktrees, source, shell, processes | | | yes |

The team server asks the Authority whose a credential or a machine key is (`GET /v1/me`, `GET /v1/machine`), and passes its
pages and `/v1` through, so there is one address.

## What the division buys

**An outage here does not reach work already running.** A daemon verifies tokens against public keys it already holds;
`src/enroll.ts` is the one request it ever makes of this service. So an Authority that is down stops new sign-ins, new
tokens and new machines.

**Nobody's source is in the same process as the signing key.** That key mints every token and lives in one SQLite file,
0600 inside a 0700 directory, wrapped under `REEMOAT_CP_KEY_SECRET` where one is set.

## What holds the line

Two ratchets in `identitycheck`, under "what the Authority may reach". Widening either is a diff rather than a discovery.

1. **What it imports.** `packages/control-plane/src/**` reaches the repository root for three files, `src/auth.js`,
   `src/http.js` and `src/token.js`, all of them wire vocabulary. `deploy/docker/Dockerfile` copies them into the runtime
   stage, so another import is a change to both, or an image that fails at runtime.
2. **What it answers.** No route path names an agent's work: no `sessions`, `prompts`, `agents`, `worktrees`, `files`,
   `diffs` or `events`. The `/v1/me/sessions` routes are listed by name as the exception: those are sign-ins.

Neither is a security boundary. What they buy is that the shape stays legible.

**`packages/control-plane` may import from `src/`; nothing in `src/` may import from it.**

What would be over the line: a session title, a transcript index, a file listing, a count of turns. Each reads as
convenient, and each ends with somebody's work in the process that holds the signing key.

## What a browser reaches here

The five sign-up and recovery screens and the three legal documents. The list is closed, so every other address answers
the error envelope; the team server serves the page itself. `/confirm`, `/reset` and `/verify` are opened from a mail
client and `POST /v1/forgot` is the only remedy for a forgotten password, which is why these screens have no off switch.

Authentication is a bearer token, never a cookie: `src/cors.ts` answers `Access-Control-Allow-Origin: *` and never sends
`Access-Control-Allow-Credentials`, and that wildcard is only safe while no credential is ambient.

## Grants

A grant is `(user, machine)`. A device signs in *as* a user and is never an authorization subject. **A grant is full access
to the machine**: anybody granted it sees all of the work on it.
