---
paths:
  - src/acp/systems.ts
  - scripts/doorprobe*
  - src/agentask.ts
  - packages/web/src/agents.ts
  - packages/web/src/ui/AgentIcons.tsx
---

## A harness is not a system

A *harness* is the CLI that runs the loop; a *system* is who serves the model and who
you sign in to. A harness is pointed elsewhere with ACP's `providers/set`
(`acp.methods.agent.providers.set`) between `initialize` and `session/new`; its
configuration is process-scoped and applies to later sessions, which matches one
adapter per session. Never an environment variable, never `~/.codex/config.toml`
(`acp/agents.ts`'s reason). Q7.114. Where the harness has a door, what it is pointed at
is this daemon's gateway and never the vendor: `model-gateway.md`.

| Adapter | `agentCapabilities.providers` | `providerId` | `supported` |
|---|---|---|---|
| `claude-agent-acp` 0.73.0 | `{}` | `main` | `anthropic`, `bedrock`, `vertex` |
| `codex-acp` 1.8.0 (1.1.9: `custom-gateway`) | `{}` | `openai` | `openai` |
| `kimi`, `opencode`, `grok`, `cursor-agent` | absent | — | `-32601` (grok: no method) |

- **`providerId` is read off the agent's answer, never written down** (`acp-agents.md`'s
  "by `category`, never by `id`").
- **Marker and call are read separately, and both are needed.**
  `agentCapabilities.providers` is an empty-object marker compared `!= null`, never
  `=== true`; it says only that the methods exist. Accepted protocols are on
  `providers/list` alone. `AcpClient.routing()` answers `null` on every failure,
  including a marker that said yes and a call that said no.
- opencode is the native side of two systems with no sign-in: `agent-catalogue.md`.
- grok has no marker signed out or keyed, so `SYSTEMS.xai` names it a `nativeHarness`
  with no `endpoints`. Signed in by `grok login`, an `authenticate` is harmful.
  `ACP_AUTH_METHOD` is which id spends a pasted key, `SessionRuntime.authMethod`
  whether there is one; `agent-login.md`, `acp-agents.md`. Q6.110.

## A published list is names, not models

Read through `AgentAskRuns.capabilities`, **ids and names both**: kimi publishes
`kimi-code/kimi-for-coding` (**K2.7 Coding**), `kimi-code/k3` and others while
answering `null` to `providers/list`. Q3.480.

- **`source` is about names, never models.** The two routes into Moonshot overlap in
  models, not spellings — Kimi Code runs a K2 — so a sentence from `source` may say only
  that a **name** is absent, which is what `pairFailure` answers. Q3.486.
- **The two lists are two products** (`~/.kimi-code/config.toml`): Kimi Code talks to
  `api.kimi.com/coding/v1` (subscription, plan-scoped names); `SYSTEMS.moonshot` routes
  at `api.moonshot.ai/anthropic` (pay-as-you-go, public ids). Nothing asserts any pair
  is the same model, so they are never merged; a wrong equivalence silently runs a
  model the row does not name. Q3.488.
- **A refusal names the missing name, never the one to use instead**:
  `<harness> has no model called <model>.`
- **The CLI's refusal is driven**: `kimi acp` answers `session/set_config_option` with
  an unpublished id with `RequestError: Internal error`, so a greyed row is kimi's
  fact. Q3.487.
- **The key.** No harness chosen: a **table** spelling runs only routed and needs the
  pasted key — always; a **published** one proves its native harness keyed — never
  (Q3.499). Harness chosen: the pairing decides, and since `nativeModelPrefix` relates
  a system's two spellings, a row opencode published can run routed and then needs the
  system key. Q3.514.

## How a model is named

- **Routed:** `ANTHROPIC_MODEL` at spawn plus `ANTHROPIC_CUSTOM_MODEL_OPTION`. The
  doors tried and the two set are at `ROUTED_MODEL_ENV` in `src/acp/systems.ts`; the
  undocumented one alone lets a CLI update remove the feature silently. Measured, not
  read off source (`applyAvailableModelsAllowlist` misleads). A plugin harness names
  its own variables — `plugin-contributions.md`.
- **Native:** `session/set_config_option` under `category: "model"`, after
  `session/new` **and after `session/resume`** (both publish `configOptions`), validated against what this agent just
  published, never a cache. The table picks the door, never a call site, on every
  launch.

## Invariants

- **No request names a base URL, a header name or an environment variable** (the
  property `AGENT_LOGIN` claims): it names a `SystemId` and a table resolves it, or a
  caller could point somebody's key at its own host through the team server. A plugin's
  `plugin.json` may add a row (fetched from one hardcoded host at a 40-hex commit after
  a consent screen, fixed for that install), so reachable hosts are not a constant of
  this repository. `plugin-contributions.md`.
- **A harness with a door holds a credential of this daemon's, good for its own
  process, and the vendor's key reaches no agent** (`model-gateway.md`, Q7.157). A
  plugin's harness has no door and is handed the vendor's own in `providers/set`'s
  headers, one hop from a command line (Q6.123). `daemoncheck` asserts both.
- **`hostable` is the only place the matrix exists, on each side**: two agent answers
  plus a table row, never written out, driven as a sweep over the whole matrix. On the
  daemon it is `routeFor`'s refusal, and `applySystem` sends the same call's route.
- **A system names `endpoints` by `WireProtocol`**, most preferred first; `apiType` is
  only what an older client reads. ACP's `supported` is coarser (`ACP_API_TYPE`). Q7.155.
- **Routable and un-pinnable must refuse**: `hostable` folds in `ROUTED_MODEL_ENV`, or a
  pairing quietly runs the endpoint's default. It fires only on a launch carrying the
  routing options: with `options.system` absent `applySystem` returns at its first line
  and `spawnEnvOf` returns `{}`, so a site that drops the system passes every guard and
  `SystemRoutingError` cannot fire. The bag lives in `ManagedSession.launchOptions`
  alone. Q2.215.
- **On a native pairing the refusal is `pinNativeModel`'s**, called from both
  `Session.start` and `Session.openResumed` (Q2.217). It answers rather than throws;
  `start` wraps it in `SystemRoutingError` (502); `openResumed` resumes anyway and
  pushes one `error` event with `data.code` `model_not_pinned`, naming the model asked
  for and the one it came back on, since refusing would strand the conversation
  (Q2.216). "No longer offered" is not "not on it": `pinNativeModel` answers `null` for
  the second (Q2.220). So a pairing `POST /sessions` refuses is resumable, by decision;
  assert both arms.
- **`methodNotFound` on `providers/set` fails the start**, `502 system_not_routable`, no
  fallback arm. It fires after `registry.create` has made the workspace, like
  `agent_auth_required`; `AgentAvailability` catches the commoner case earlier.
- **A model is never validated against a table**; the agent or provider refuses it at
  use, by name. The only bound is a length.
- **`sessions.agent` still holds the harness.** A custom agent is a reference in
  `sessions.custom_agent`, resolved at every launch through a thunk, so editing a
  preset changes its sessions and `resolveAgent`, resume, `signOutSessions` and restore
  never see the column. A preset deleted or re-pointed under a sleeping session resumes
  it on the bare harness: the resolver answers `{harness, system, model}` and
  `ManagedSession.assembled` **compares** the harness rather than using it. Q2.216.
- **`registry.setCustomAgents` is a setter and must be called before `restore()`**
  (`elicitationAllowed`'s argument), or a session resumes on a bare harness silently.
  The thunk's answer carries the harness, off `stores.customAgents.get(id)`.
- **The client's `hostable` is a courtesy, not the gate.** The daemon refuses on the way
  in; both sides are asserted separately on the same fixtures.

## The refusals in words

`packages/web/src/agents.ts` words why a pairing cannot run; `webcheck` pins the strings. No page
draws them today. **Every refusal is a sentence and uses no word from the wire.** Pairing
sentences name harness and model, dropping the harness on a row titled with it; the no-key one
names the system. Q3.474, Q3.483.

**Could not be asked is not refuses.** `routing: null` means either; `capabilities[id].error` is
set only when the ask failed, and is read first. Q3.482.

| `pairFailure` | Drawn as | On a row titled with the harness |
|---|---|---|
| `"host"` — cannot be *pointed at* the system | `<harness> cannot run <model>.` | `Cannot run <model>.` |
| `"name"` — can, but the spelling is the other route's | `<harness> has no model called <model>.` | `No model called <model>.` |
| neither, routed pairing with no key — weighed **last** | `No <system> key on this machine.` | unchanged |

`harnessRowRefusal` and `choiceRefusal` order identically, settled failure first, with
`hostable` checked first; rows in the same situation read identically. Q3.497. **"has no model *called*" is load-bearing**: without
"called" it claims the harness lacks the model; naming the harness's spelling asserts
the equivalence. One sentence covers both directions; `hostable`'s "Only <X> can run
<Y> models." differs because its remedy does. Q3.486, Q3.488.

`hostable` asks "can this harness be pointed at this system" and its sentence is the
daemon's `502 system_not_routable`; `choiceRefusal` asks "can it run this model", calls
`hostable` for the answer and drops its words. Never forward one as the other.

## Where the cost is

Per-cell cost is empirical, not structural (Q7.31). Routed rows come from vendors'
published Anthropic-compatible endpoints and are **not driven end to end**: a wrong
header shows as a 401 from somebody else's API. A row cannot be detected keyless (the
endpoints disagree on conventions; OpenRouter excepted). Per-row evidence is in
`SYSTEMS`.

## Layout

| File | Holds |
|---|---|
| `src/acp/systems.ts` | The table, the compatibility rule, both halves of a routed launch, the store ports, `MachineCatalogue` (what a machine offers against what ships) |
| `src/agentask.ts` | One spawn, two answers; `AgentCapabilityReader` is `server.ts`'s port, drivable with no agent |
| `packages/web/src/agents.ts` | The client's refusals, catalogue and default name, DOM-free for `webcheck` |
| `packages/web/src/ui/AgentIcons.tsx` | Our glyph per harness, not vendor marks; exhaustive over shipped ones, a monogram for a plugin's |
| `packages/web/src/team/machine/Providers.tsx` | A machine's providers on the team page, where a key is pasted |

## Bounds

| | |
|---|---|
| A system key | 8 KiB, the pasted agent credential's constant |
| An assembled agent | 80 chars of name, 256 of model id |
| `GET /agents/capabilities` | One process per harness, no prompt, cached `MODELS_TTL_MS` (10 min) or until the build changes, under `MAX_CONCURRENT_ASKS` (2) |

## Easy to undo by accident

- `AgentAskRuns` must run in an empty directory the daemon owns, never a session's workspace: the model scope grants no file access.
- In `AgentAskRuns`, call `freed()` wherever `inFlight` shrinks; a removal without it leaves queued asks parked for ever.
- In `AgentAskRuns.ask`, keep `stopIfGone` inside the `try` after `Session.start`, or a caller that left leaves the agent process undisposed.
- `AgentAskRuns.start` passes a permissions resolver that refuses; drop it and the default allow-once lets an unseen agent approve its own tools.
