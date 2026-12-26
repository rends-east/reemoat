---
paths:
  - packages/web/src/agents.ts
  - packages/web/src/ui/agentCard.ts
  - src/acp/systems.ts
  - packages/control-plane/src/app.ts
---

## Where a model's name comes from

`agent-systems.md` answers which harness can be pointed at which system; this file
answers **whose spelling a model is under, and who published it.**

| Source | Read by | Reaches a client as | Key |
|---|---|---|---|
| The harness's own `configOptions`, `category: "model"` | the daemon, `GET /agents/capabilities` | `source: "published"` | never — the agent's own login covers it |
| `SYSTEMS[id].models`, written down | the daemon, `GET /systems` | `source: "table"` | always — a table id is the *routed* spelling |
| A plugin's `contributes.systems[].models` | the daemon, off the manifest | `"table"`, indistinguishably | always |

The control plane's CSP still names `https://openrouter.ai`; no page here reads that catalogue.

## One harness, two systems

- **opencode is the native side of OpenRouter and OpenCode Zen and publishes one list
  holding both** (`openrouter/qwen/qwen3-coder`, `opencode/big-pickle`).
  `nativeModelPrefix` divides it: a system with one takes only the published ids
  carrying it, stripped; a system with none takes everything (its harness serves one
  system).
- `SYSTEMS.zen` names no `endpoints`: nothing here has driven its own, and a row is a
  measurement. `anthropic` and `openai` name their vendors' API endpoints, for an API
  key that is another product than the sign-in their harness holds (Q7.159).
- **A plugin's provider may only name a harness that plugin added**: `nativeHarness`,
  `loginVia`, `keyEnv` and `nativeModelPrefix` take a local id from the same manifest.
  Naming a built-in would let a manifest assert a vendor's two lists are the same models
  and put a sign-in card for somebody else's CLI under its heading.
- **`loginVia` means whose CLI owns this system's credentials**, never where a wizard is
  (opencode has no sign-in and is named). It decides whether the system is signed in to
  through that harness or holds a bare **system** key.
- **A row that is not routable must name a `loginVia`**: a system credential is only
  spent in `providers/set` headers, so a key box on a row with no `endpoints` would store a
  secret and never send it. `daemoncheck` sweeps the whole table for it.

## Two spellings for one model

**Only OpenRouter relates its two lists**: one catalogue behind one account, so
opencode's `openrouter/qwen/qwen3-coder` is the endpoint's `qwen/qwen3-coder`.
Moonshot's are two products (Q3.488). `SystemConfig.nativeModelPrefix` records the
relation and is the only place a stored id is respelled.

- **Everything stored, sent and shown is the endpoint's spelling**, so
  `custom_agents.model` survives a harness swap.
- **`pinNativeModel` puts the prefix back** at the last moment, idempotently.
- **`allModels` strips it** off a published id, so the lists dedupe to one row.
- **`pairFailure` reports no name failure** where a prefix relates them; both arms are
  suppressed.

**Published wins the dedupe**: its presence proves the native harness is keyed (opencode
publishes six signed out, 362 keyed), so `keyMissing` reads `published`. **The name goes
the other way**: where both exist the table's wins, since opencode publishes
`OpenRouter/Claude Opus 5`.

## Which provider is at the top

- **`SYSTEM_IDS` is the default order of the built-in rows**: Anthropic, OpenAI,
  OpenRouter, Cursor, xAI, Moonshot, Z.ai, MiniMax, OpenCode Zen. Plugin providers are
  appended after every built-in, sorted by plugin id, never inserted mid-list.
  `plugin-contributions.md`.
- **`readyFirst` in `agents.ts` lifts every provider this machine can run** above the
  rest; `SYSTEM_IDS` orders each half and is the only place the default is written.
  Q3.535.
- **"Ready" is `keyMissing`'s own answer**, the function that greys the rows, so order
  and greying cannot disagree. Never `system.keySet`: a published id proves the native
  harness holds its own credential.
- **`some`, not `every`**: one runnable model floats the provider.
- **Applied inside `allModels`, never `groupModels`**.
- **Stable**: the rank is one number, `(ready ? 0 : N) + position`.
- OpenCode Zen is not exempt.

## Grouping

**One heading per provider**: `groupModels` groups on the system alone, and
`supportingHarnesses` says which harnesses can run one model. Q3.480, Q3.486, Q3.503.

`unreadSystemsNotice` reads `AgentCapabilities.error`, set only when the ask failed, so a harness
that published nothing says nothing. All of this is pure, in `agents.ts`.
