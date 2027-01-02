---
paths:
  - packages/web/src/ui/tail.ts
  - packages/web/src/ui/Markdown.tsx
  - packages/web/src/ui/DiffView.tsx
  - packages/web/src/ui/AskCard.tsx
  - packages/web/src/ui/Bubble.tsx
  - packages/web/src/ui/ImagePreview.tsx
  - packages/web/src/ui/links.ts
  - packages/web/src/diff.ts
  - packages/web/src/permission.ts
  - packages/web/src/elicitation.ts
  - packages/web/src/preview.ts
  - packages/web/src/team/session/SessionPage.tsx
  - packages/web/src/team/session/connection.ts
  - packages/web/src/team/task/Steps.tsx
---

**The transcript.** Agent output is markdown with raw HTML off (untrusted text quoting an
untrusted repository); a person's message is never markdown. `Markdown.tsx` is memoised on a
coalesced run's joined text. The ask card is `ask-card.md`'s. The team page draws a session in
`team/session/SessionPage.tsx` (rows from `buildTail`, steps in `team/task/Steps.tsx`).

**Markdown and messages**
- **Markdown keeps the list marker written.** mdast records neither `1)` nor `1.`, so
  `remarkListDelimiter` in `ui/mdlist.ts` reads it from `file.value` at
  `position.start.offset` and marks the list; `index.css` draws `counter(list-item)` on
  `::marker`; `list-decimal` stays as the fallback, `start` is passed through.
- **Nesting past 48 is drawn as written** (`remarkShallow`), a line opening 200 markers unparsed
  (`piledUp`). Q3.775.
- **A table cell keeps its words whole**: the body's `wrap-anywhere` is reset on `td`/`th`
  (`overflow-wrap: break-word; word-break: normal`), or min-content drops to one character
  and auto layout crushes a short column. An overlong token scrolls the table. Q3.704.
  A column whose every cell is at most `SHORT_CELL_CHARS` is `whitespace-nowrap`
  (`remarkShortColumns`, `ui/mdtable.ts`). A class against `${…}` is invisible to Tailwind's
  scan; `webcheck` sweeps for it. Q3.705.
- **A person's message is drawn exactly as sent, never parsed**: `UserBubble`,
  `whitespace-pre-wrap wrap-anywhere`, no anchor. Reverses Q3.639. The message box sends `sentText`
  (surrounding blank lines and trailing whitespace go, indentation stays). The box never
  rewrites a keystroke: `VERBATIM_FIELD`. Q3.646, Q3.647.
- **A bubble is sized to its text**, `ui/hug.ts` (CSS `fit-content` leaves wrapped text at
  `max-w`): reset, then read, then write, never interleaved; one shared `ResizeObserver`
  watching each row; lines walked as text nodes. It declines attachments and images.
  Bounded by Q3.637.
- **Only the text is selected**: `column-span: all` on the markdown body, the user bubble
  and the transcript column, plus `pre`, `td`, `th` inside them. All three placements are
  needed (a `flex` container between root and text restores the selection fill). Never a
  transform. `remarkListItemBlocks` marks a tight list item `spread`. No zero-width `::after`.
  Q3.638. A triple-click on inline code selects the span (`selectWholeSpan`). Q3.691. In a
  user's message the selectable element is a wrapper inside the padding, with `select-none`
  on the row and the padded box (`select-text` on the box does nothing; verify in a real
  `WKWebView`, since a programmatic `Range` ignores `user-select`). Q3.636.
- **A link is drawn only where there is somewhere to go**: `openableHref` in `ui/links.ts`
  allows `http`, `https`, `mailto`, else `null` and plain text. Widening it launches a
  program named by an agent-chosen string; a workspace file goes through
  `GET /sessions/:id/files` with a header. Not the XSS guard: react-markdown empties
  `javascript:` upstream. Q3.300. Words naming another site are followed by the real one (`otherSite`, Q3.774).
- **An image is drawn as text**: `Markdown.tsx` overrides `img` and binds no `src`, since
  react-markdown allows `https:` and an agent-chosen URL would be fetched on render from the
  origin holding `reemoat.credential`. The alt text stays; workspace images come through
  `ImagePreview` from a `Blob`. The CSP is defence in depth: `img-src` is `'self' blob: data:`
  (`packages/team/src/front.ts`). Q7.86.
- **A picture is drawn alone and opens in `ImageViewer`**, a `sheet` dark in both palettes; its
  file line is only the `fallback`. Q3.752.

**What a row is**
- **A stopped turn says so in words**: `stopReasonText` in `tail.ts`, which falls through to the
  identifier for an unknown value. `taskFloor` keys on `stopReason !== "end_turn"` alone.
- **`showsInTranscript` refuses status lines, workspace rows and `turn_end: end_turn`**;
  other stop reasons stay, except `agent_error`, whose rejection is the row above, and
  `abandoned` (Q2.231). Both still raise
  `taskFloor`, which runs before the gate; `webcheck` pins each pair. Q2.218.
- **A run of agent text is keyed on `messageId`** as well as `role` and `thought`, since
  parts join with no separator. The daemon numbers what the agent did not: the first id
  latches, then an unnumbered message gets a `~`-prefixed id; an agent numbering nothing
  keeps `null`. Q3.604.
- **A stopped task's notice is a row, not prose**: `stopsTask` matches an agent run under a
  `~` id that is the daemon's `1 task stopped` or opens with the adapter's sentence (a line
  logged before the daemon reworded it); `buildTail` emits a `StoppedNode`, folding stops
  with nothing drawn between them into one count keyed on the oldest. Q2.257.
- **A thought is not drawn**, suppressed in `tail.ts`, and still flushes the run.
  `buildTail` flushes the text run only for events not in `TRANSCRIPT_SILENT` — keyed on the
  set, never `showsInTranscript` (`turn_end: end_turn` is a boundary); `webcheck` fails both
  ways. Q3.100. Nor `drawnElsewhere`'s rows (Q3.762).
- **A request and its answer collapse to one row**, keyed on whether an answer exists, never
  the request's `decision` (null for its whole life).
- **A settled question draws what was asked**: `ElicitationResolvedEvent` carries
  `message` and `{key, label, value}`, and `answeredQuestions` recovers each question's
  wording from the arguments of the call `askedThrough` merges away, joining by identity on
  the chosen label, never by parsing `question_0` / `<question>__other`; a label two
  questions share matches neither. Joined in `tail.ts` as `EventNode.asked`; `null` draws as
  before (call outside the window, `rawInput` the `{truncated, bytes}` stand-in, or not an
  `AskUserQuestion`). cursor's and codex's `ask_question` read alike (`askedInput`); the
  call, the daemon's yes and a late answer's `answers` prompt draw nothing, and the call
  folds wherever it lands (`callsCardsStandFor`: codex may announce it after the card).
  Q2.251.
- **Consecutive plan updates are one card where the newest landed**: `planFloor` in
  `buildTail`, consecutive over emitted nodes (one compare on `collected.length`). `flush()`
  runs first, so a message between two plans keeps both. `plan` stays out of
  `TRANSCRIPT_SILENT`. No absorbed count. The row is keyed on the newest seq. Q3.455.
- **A run of consecutive tool rows is one row**: `foldRuns` makes a `GroupNode` whose
  sentence (`runSummary`) has clauses from ACP's `kind` in first-appearance order and
  `+N −M`. A run of one is never wrapped. Q3.105. A run never swallows a refusal or an unclassifiable
  answer, an unanswered request, any question, a subagent, an orphaned failed update, or a
  non-tool-call; each breaks it. A top-level call that never finished and has a turn end or
  agent start after it is `turnEnded`: not live, drawn `Minus` (Q3.702). An approval folds. The verdict comes from `permissionDecisions`, never `outcome`
  (`selected` includes every `reject_*`); unknown is not foldable. Q3.106.
- **A file change draws a diff with the client's own counts.** `diffLines` in
  `packages/web/src/diff.ts` is the package's one line-diff, shared by the transcript and
  the approval card via `ui/DiffView.tsx`: a trim plus a bounded LCS (codex sends whole
  files). Counts come from the event; `GET /sessions/:id/changes` is not called. Accepted: a
  claude `Write` reports `oldText: null` when overwriting; an event clipped by the 128 KiB
  cap makes `unavailable` refuse a diff and `changeCounts` answer `null`, never 0. Q3.104.
  kimi's `diff` + `fs_write` pair is one row: matched on the path, one credit per absorbed
  change, one direction only, never on content (Q3.108). `DiffView`'s body paints
  `bg-surface` inside a `raised` frame; on `raised` the tints are invisible.

**Loading** (`team/session/connection.ts`)
- **A page opens at the end**: the last `TAIL` (400) events, over HTTP and the stream. `Show
  earlier` pages one more back, keeping the scroll where it was.
- **A gap is only one the daemon reported**, never one the client invented: a page's `gap` is the
  line saying the machine no longer holds some of the earlier part. Q3.46, Q3.47.

**Bounds.** Transcript diff: 250 000 LCS cells (`MAX_LCS_CELLS`) after the trim, past which
one replacement block marked `wholeFile` (Q3.104); 60 drawn lines per file
(`DIFF_MAX_LINES`), `omitted` carrying the rest, counts staying true totals; 2 context lines
(`DIFF_CONTEXT`); a word-level mark dropped past 60% of its line (`MAX_MARK_SHARE`, Q3.301);
400 chars (`MAX_MARK_CHARS`) the longest pair compared by character.
`changeCounts` memoises in a `WeakMap` keyed on the event, so `buildTail` may ask on every token.

## Easy to undo by accident

- `PREVIEWABLE_TYPES` in `preview.ts` is an allowlist: never widen it to `image/*`, since SVG can carry script and would run on the origin that holds the credential.
- A blob URL from `ImagePreview` has this origin: draw it only in an img, never `window.open` or an iframe, and never type the Blob with the agent's mime.
