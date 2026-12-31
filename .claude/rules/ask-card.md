---
paths:
  - packages/web/src/ui/AskCard.tsx
  - packages/web/src/permission.ts
  - packages/web/src/elicitation.ts
  - packages/web/src/team/session/Asks.tsx
  - packages/web/scripts/webcheck.permission-card.ts
  - packages/web/scripts/webcheck.elicitation-and-links.ts
---

# The card the agent waits on

One shape for every question and approval, whether it arrived as
`session/request_permission` or as an elicitation. `ui/AskCard.tsx` owns the frame; its two
bodies, `PermissionAsk` and `QuestionAsk` (`team/session/Asks.tsx`; generic, so an MCP schema
renders as well as `AskUserQuestion`), know nothing of each other. `permission.ts` is what is
being approved; `elicitation.ts` the form, reading no field name ever.

**The frame**: the collapse, the ✕, the numbered answer rows. The session page draws it
`inline`, in flow: never folded, and it takes no key, no focus and no Escape. Every option is
visible at once; never hide a reject behind a disclosure. The spinner overlays the label.
De-emphasis in fill and border, never text. **Only the context box is selectable** (the plan,
command or diff is the agent's side of the conversation); the title, the answers and the ✕
are controls. Q3.39, Q3.717.

**Nothing a person taps to answer an agent is under 44px**: a mis-tap here approves,
refuses or submits (Q3.632). A control routed through `IconButton` adds `tap` and has its own
entry.

**Cancelling is a ✕ at the top right**, in its own group behind a hairline
(`border-l border-edge/60 pl-1 ml-1`), open card only. The footer is answers only: a request
with no options is answered by the ✕. Q3.584.

**A row says how many answers you may pick**: `AskOption.mark` is `"one"` or `"many"`,
drawn by `ChoiceMark` as a circle or a `rounded-none` box (never `rounded-sm`, which reads
as a circle). Absent draws nothing, as on every permission. `many` claims `role="checkbox"`;
`one` takes `aria-pressed`, never `role="radio"` (no arrow-key roving). Q3.586.

**Your own answer** displaces the pick it replaces (`displacedBy`), and `elicitationAnswer`
stops sending an alternative while its question holds a value. **Submit needs something to
submit** (`canSubmit`: no problems and a non-empty body), and Skip says nothing:
claude-agent-acp marks no `AskUserQuestion` field `required`. Q3.588, Q3.590, Q3.592.

**A plan is the one payload rendered**: `context.plan`, from a `plan` field in the tool's
arguments, drawn through `Markdown`; everything else is verbatim (`drawnText`: a text block
may be the command, so it is never parsed, and a character that hides or reorders is drawn by
its name, Q3.774). A plan survives only when the request authorizes nothing (no command, body,
diff or location: `askedQuestion`'s test). Q3.452.

**Buttons carry meaning by position**: the refusal alone on the left, the reversible
approval filled on the right, as nested groups, never one row with a `flex-1` spacer. An
option that cannot be a button gets a different layout, never a deletion. `permissionLayout`
decides by length, never by id or wording: past `BUTTON_LABEL_MAX` on any approval's
rendered label the card draws `rows`; a refusal never decides it. `permissionButtons` still
orders refusals first and names one `primaryId`. Q3.92, Q3.470.

**`planControls` in `permission.ts` curates claude's plan-mode options by `optionId`**
(`PLAN_SHAPES`, exact set equality, else `null`); `webcheck` drives it and the session page
does not use it. Q3.453, Q3.585, Q3.594.

**`optionLabel` substitutes our word only when the kind identifies the option**: codex's
two `allow_always` entries must never both read "Always allow"; `webcheck` pins it. A plan's
options keep their names (`optionLabel`'s `plan`), or grok's would read *Allow once*/*Deny*
over *Approve plan*/*Abandon plan*. Q2.235.

## Easy to undo by accident

- `AskCard` wraps its title with `wrap-anywhere`: never truncate or clamp what an agent asks, or a person approves a command they could not read in full.
