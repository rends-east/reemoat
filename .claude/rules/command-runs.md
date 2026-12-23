---
paths:
  - src/runs.ts
  - packages/protocol/src/command.ts
  - packages/web/src/runs.ts
  - packages/protocol/src/runText.ts
  - packages/web/src/runSocket.ts
  - packages/web/src/ui/RunOutput.tsx
  - packages/web/src/ui/TerminalPanel.tsx
  - packages/web/src/ui/runAccess.ts
  - packages/web/src/ui/runContext.ts
  - packages/web/src/ui/xterm.ts
  - scripts/daemoncheck.command-runs.ts
  - packages/web/scripts/webcheck.command-runs.ts
---

# Running a command from the conversation

A ▷ on an agent's shell block runs it on the session's machine, as its owner, in a pty; the
output is a card under the block, and the card's `>_` alone opens a terminal beside the
conversation. Q2.287 (the daemon), Q1.664 (what protects it), Q3.757 (where it is drawn),
Q5.122 (the one socket a client writes to).

## What protects it (Q1.664), and where each is enforced

- **A press, never an agent.** No MCP tool, plugin method or route an agent reaches starts a
  run. Adding one reverses Q1.664, not extends it.
- **`machine:admin` on every route** (`admin` in `server.ts`); `GET /runs/available` skips the
  switch so it can say `off`/`locked_off`, every other route answers `403 runs_off`, `DELETE`
  included (turning the switch off stops every live run, so nothing is left unstoppable).
- **Only the agent's own text**: `commandInMessage` joins the message from `fromSeq` (its first
  `text` event) over exactly the rows the transcript draws a message through (`JOIN_SKIPS`,
  `TRANSCRIPT_SILENT`'s members, plus `drawnElsewhere`'s rows, Q3.762). Change one set, change the other: a row the client draws
  through and the daemon stops at refuses a command the person can see
  (`409 command_not_in_message`). A fence indented under a list item is compared flush-left.
  A block behind `$ ` or `! ` on every line runs without it (`withoutPrompt`, Q2.292).
- **No hidden character**: `commandRefusal` in `packages/protocol` is the one copy; the client
  draws ▷ `aria-disabled` with `REFUSAL_SENTENCES`, the daemon answers `400 command_refused`
  with `detail.reason`.
- **Finished messages only**: the client's `finished` (`!working` or not the newest row); the
  daemon's `409 message_still_streaming` while a turn holds the message open.
- `agentEnv()`, the session's folder, `$SHELL -lc` (absolute and executable, else zsh/bash).
- **The agent is told when the command ends, by the daemon** (Q2.289): `reportRun` sends
  `outputMessage` (`packages/protocol`, the command, how it ended, the newest 8 KiB of what
  `screenText` leaves) as its person's message marked `run`, through `deliverMarked`, the
  `ask_question` answer's door: an idle agent at once, a working one behind its turn. It
  wakes as a peer's message would (`"peer"`): a parked or interrupted session, never one its
  person stopped. Not for a run stopped with its session or by the switch (`quiet`), nor at
  shutdown. Whatever stops it is one `error` line. Nothing in the app sends output.

## The daemon

- **`@lydell/node-pty`**, loaded lazily; a failed load is `no_pty`, never a throw. The desktop
  payload installs `--omit=optional`, so `build-daemon.mjs` pins each target's platform package
  (`TARGETS[].pty`) as it pins esbuild; `nativecheck` asserts both per row.
- Output is a 1 MiB ring by absolute byte offset; `command_exit.tail` the last 64 KiB. Signal
  exit reports `code: null` (node-pty says `exitCode: 0, signal: 15`).
- Stop: SIGINT, SIGTERM, SIGKILL to `-pid`, a second apart, each only while the group lives.
  Shutdown kills every group and writes no `command_exit`: an unended `command_run` reads as
  interrupted.
- **The attach socket has its own `createNodeWebSocket`** (`maxPayload` 64 KiB × 6 + 1 KiB, since
  JSON writes a control byte as six); the session stream's 1 MiB bound is untouched. Upgrades are
  routed by path in `guardedInjectWebSocket`.
- **A client message may arrive binary**: the relay's responder forwards a reassembled message as
  a Buffer (`src/e2ee.ts`), so `RunAttachment.receive` decodes bytes as UTF-8. Over loopback it
  is text. Anything not understood is ignored, never answered by a close.

## The client

- `CodeBlock` reads `RunContext` (the conversation's, from `useRunAccess`) and `MessageContext`
  (only `TextRun`'s agent rows provide it, so ▷ appears nowhere else); `COMPONENTS` stays
  module-level for `MarkdownBody`'s memo.
- The card shows the block's newest run (`latestRun`: same command, same `fromSeq`), live from
  `RunAttach` (`runSocket.ts`: replay by offset, rotation at `exp − 60s`, 4401 as `stream.ts`;
  after four misses it says `gone` and goes on asking, Q3.774),
  ended from the tail. `screenText` reduces bytes to what a terminal would leave.
- `TerminalPanel` is `TaskPanel`'s shape on its own `--term-w`; one right panel at a time
  (`SessionView` closes the other). xterm.js is named in `ui/xterm.ts` alone and imported
  dynamically; its stylesheet is installed with its cursor rules stripped (Q3.627). Keys typed
  into it stop at its host, and a focused xterm counts as typing.
- A `prompt` marked `run` is `RunSentRow`, one faint line off the run's record, never a bubble:
  the card above already shows the output.

## Bounds

4 live runs per session, 16 per daemon (`429 run_limit`, `detail.scope`); a command 16 KiB;
an input message 64 KiB; size clamped to 2–500 × 1–200; a joined message 4 MiB; an ended run
kept 1 hour; the agent is sent the last 8 KiB (`SENT_OUTPUT_BYTES`).
