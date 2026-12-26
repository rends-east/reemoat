---
paths:
  - packages/web/src/remembered.ts
  - packages/web/src/ui/arriving.ts
  - packages/web/src/ui/chunk.ts
  - packages/web/src/ui/ScreenStack.tsx
  - packages/web/src/ui/rowWindow.ts
  - packages/web/src/ui/wide.ts
  - packages/web/src/ui/follow.ts
  - packages/web/src/wake.ts
  - packages/web/src/resume.ts
  - packages/web/src/main.tsx
  - packages/web/src/App.tsx
  - packages/web/src/store.ts
  - packages/web/scripts/webcheck.remembered.ts
  - packages/web/scripts/webcheck.follow-and-wrap.ts
---

# What keeps the app still while things arrive

A circle is for the network failing, never for a wait. Q3.763 to Q3.773. `reach.md` owns what a
failure says and its quiet window; `web-transcript.md` what a conversation draws.

## A launch draws what this device last saw (Q3.767)

`remembered.ts` keeps it, the store decides when: `recall` in `bootstrap`, before anything is
asked; `rememberSoon` / `remember` after a listing, an open or an event, at most every
`REMEMBER_EVERY_MS`, and on hide.

- **Two stores, both under the account** (`rememberedAccount`): the list in local storage,
  conversations in an IndexedDB of their own. Null until the shell has proved whose it is, and
  then nothing is kept. Another account's is never read or touched.
- **A remembered row says nothing of now**: `lastingRow` drops status, turn, questions and
  controls, so no count, bell or badge can come from one. Anything a snapshot gains that is
  only true at the moment it was read is dropped there too.
- **`listed` is what tells a remembered row from an answered one**: the dot's slot is empty and
  New session waits until a machine is in it. `registryKnown` stays false through a recall.
- **The first answer always wins**: `instances` holds `""` for a remembered machine, so its
  first listing is another process's (Q3.711). A row with no `rowAsOf` was never confirmed and
  goes with that listing, a cut one included, unless it is open.
- **A conversation waits for its copy** (`recalling`, `RECALL_PATIENCE_MS`), then streams from
  where the copy ends.
- **`standing`** draws a conversation begun again as it was until its page or its replay lands.
  Every path that ends a load must end it too, or a live stream runs under an old transcript.
- **Every way out of an account calls `forgetKept` before the page is left**, and `mayRemember`
  goes false first, so nothing late writes it back. A new door owes the call.
- Neither store holds a credential, `me`, or the machine's key as the server named it (Q1.657).

## A screen is drawn by the press that asks for it (Q3.768)

React keeps a fallback it has once drawn for 300 ms. So a lazy screen is a `chunk`, never a bare
`lazy`, and is in `warmScreens`' list; `main.tsx` holds the first commit for `openingScreen`,
`OPENING_PATIENCE_MS` at most.

## Screens slide over a list that never leaves (Q3.770)

`ScreenStack` moves layers already drawn; nothing between two screens begins a view transition, which
would hold the old frame until the new screen is whole.

- **`PhoneList` is one element for as long as the app stands.** Covered it is `content-visibility:
  hidden` and redrawn every `COVERED_MS`; while a slide or a finger moves it, it is the last picture.
- **The screen left is kept as it last stood** until it is off, under a clear layer.
- **Never put `inert`, `invisible` or any inherited property on a screen in the frame it starts to
  move**: it restyles every element of it. `syncInert` waits `INERT_AFTER_MS` for the same reason.
- `useWide` decides which layout is mounted and nothing else; how one is laid out is the stylesheet's.
- The drawer is built once a launch has settled and stands shut (`ready`, Q3.771). Its open state is
  `Menu`'s own: state that opens a layer does not belong to `App`.

## A conversation draws its end first (Q3.772, Q3.773)

- `useRowWindow` draws `FIRST_ROWS`, then a screen, in the press; the rest in batches while nothing is
  scrolled. What stands above the rows (`transcriptNotice`) is drawn only with the first row.
- **A reader away from the foot is held by a row** (`keep` in `follow.ts`), never by how much the page
  grew: a row may settle to another height a frame later. `settle` calls it before it judges.
- `tailOf` keeps a log's rows by the events array itself, so an array changed in place would draw stale.
- `historySpan`: 200 events, then 1000, then whole pages.

## The page is drawn at a pace while text arrives (Q3.765)

- `publishSoon` is for what the stream brings; **`emit` is for anything a person did**. One
  publish a frame, `STREAM_PACE_MS` apart, further apart where a draw is dear (`DRAW_SHARE`).
- Without `requestAnimationFrame` it is synchronous, which is what the drivers run on.

## The text and the foot move evenly (Q3.766)

- `useArriving` lets text out in whole words, `REVEAL_LAG_MS` behind; finished text and text at
  first sight are drawn whole. `Markdown` is told `finished`, and says so by default no.
- `useFollow` glides (`glideFrame`) only while text is live and by less than a screen (`glides`);
  an opening, a resize, a send and `prefers-reduced-motion` are at once. Nothing moves under a
  finger (`TOUCH_HOLD_MS`).
- A glide is behind on purpose: a scroll event during one is measured less its lag, or the glide
  reads as the reader leaving.

## The quiet window is the reader's (Q3.764)

`noteHidden` / `noteBack` (`wake.ts`) are called by `resume.ts` alone. `seenSince` dates a cause
from the return where that is later; `drawnNow` stands still while hidden. `noteReturn` re-dates
what is held and leaves what was drawn. A new thing drawn from a duration asks these, never
`monotonicNow`.

## Bounds

| | |
|---|---|
| Kept conversations | 12, each the newest 512 K characters and 4000 events, none from before a `/clear`; 30 days |
| Kept list | what each machine's listing held (60 rows); 30 days |
| Written | at most every 10 s, and on hide |
| Waited for | a kept copy 500 ms; the first commit 150 ms |
| Publishing a stream | a frame, 48 ms, or 4× the last draw; 200 ms with no frame |
| Text | 250 ms behind, a step every 48 to 300 ms; a fence coloured every 250 ms |
| Rows | 8, then 1.25 screens in the press; batches of 8 ms; 8 screens ahead on a phone, all on a computer |
| Circles | a launch 1 s, a screen's code 300 ms, a link `RECONNECT_QUIET_MS` |
