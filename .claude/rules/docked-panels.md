---
paths:
  - packages/web/src/ui/paneWidth.ts
  - packages/web/src/ui/PaneHandle.tsx
  - packages/web/src/ui/leaving.ts
  - packages/web/src/ui/sheetDrag.ts
  - packages/web/src/ui/sheetMotion.ts
  - packages/web/src/ui/terminalWidth.ts
  - packages/web/src/ui/TerminalPanel.tsx
---

# A second surface: how wide it is, how it leaves, how it is dragged away

The side terminal (`TerminalPanel`, a bottom sheet on a phone, docked right from `md`) is the one
docked panel.

## How wide a draggable pane is

**`paneWidth.ts` is the mechanism; `terminalWidth.ts` instantiates it** (`--term-w`). The state is
module state seeded from `localStorage`, never `useState` (the panel unmounts on every close). It
holds no DOM. The impure shell is `PaneHandle`, one write per `pointermove`.
**The width is a CSS custom property, never a React prop**: a re-render mid-drag would reset a
React-owned width.

**The gutter is `calc` of the same property**: `TERMINAL_PANEL_WIDTH` is `md:w-[var(--term-fit)]`,
`TERMINAL_PANEL_GUTTER` is `md:pr-[calc(var(--term-fit)+0.75rem)]`, width plus the 12px standoff,
with no second copy to drift.

## The separator

`sign` says which side of its handle the pane is on.

- `setPointerCapture`, never `window` listeners: a release outside the browser window
  delivers no `pointerup`. Capture also makes teardown structural.
- `pointercancel` reverts to the committed width. A press that never moved commits nothing
  (it would store `declared()` as a chosen width).
- Unmounting mid-drag delivers no `pointerup`, `pointercancel` or `lostpointercapture`, so a
  cleanup effect does `finish`'s restore half. The panel's separator unmounts on every
  close; Escape closes it mid-drag.
- `aria-valuenow` is required on a focusable separator (WAI-ARIA 1.2); it falls back to
  `declared()`. Keyboard and double-click on the handle are required, not decoration.
- Neither separator is reachable by a finger: `[@media(pointer:fine)]` nested inside the
  width variant, never a competing `[@media(pointer:coarse)]:hidden` (two `display`
  utilities resolve by emission order).
- One DOM read per gesture: `getComputedStyle(documentElement)` for the pane's own property
  (CSS answering); without it the first drag from a breakpoint's own width jumps.
- `col-resize` is one of the cursor exceptions, by the owner's call; `webcheck`'s allow-list
  names this path. `web-typography.md` carries the ban.
- The panel's handle is a sibling of the `<aside>`, which is `overflow-hidden` and carries
  both exit keyframes. `md:top-6 md:bottom-6`, not the card's `*-3`, so the 16px
  `rounded-2xl` corner leaves no strip end over the conversation.

## How a layer leaves

Opening is a CSS animation on mount. Leaving keeps the element with the outgoing animation
and drops it when done: `leaving.ts`, used by `TerminalPanel` and `ImageViewer`. The caller owes:

1. `shown` to the mount guard and `useDismissible`'s third argument, never `open`, or
   `#root` loses `inert` during the exit and keys reach the hidden app.
2. The transition derived during render, never in an effect (which paints a frame with no
   panel).
3. `animationend` as the clock, and the constant as a backstop that may not be deleted
   (reduced motion collapses animations to `0.01ms`; a lost `animationend` would leave
   `leaving` set forever). The backstop is the longer of a surface's exits.
4. `event.target !== event.currentTarget`, never a match on `animationName` (it bubbles).
5. A distinct outgoing keyframe, never the arrival with `reverse` (an unchanged
   `animation-name` list restarts nothing).
6. An exit on every variant that can be on screen: `TerminalPanel` is `md:animate-rise`
   arriving and `md:animate-rise-out` leaving; `md:animate-none` fires no `animationend`, so
   it lives on the other arm, never beside a standing variant.

Every sheet, drawer and scrim arrives and leaves on `--sheet-ms` and `--sheet-ease`,
`SHEET_MS` and `SHEET_EASE` in `sheetMotion.ts`; `webcheck` asserts the pair (Q3.650). The
panel spells `pb-safe` as `pb-[max(0.75rem,env(safe-area-inset-bottom))]`: `.pb-safe` is
unlayered and utilities are in `@layer utilities`, so `md:pb-0` lost to it. The scrim leaves
too, with `pointer-events-none` from the instant it starts.

## How a panel is dragged away

**One gesture, `useSheetGesture` in `sheetDrag.ts`; the surface supplies geometry**,
`useSlideSheet` for one that slides. The decisions are pure in `sheetMotion.ts`, which imports
nothing. Q3.650, Q3.651.

- **A finger is on the touch stream, never the pointer stream** (the engine sends
  `pointercancel` wherever `touch-action` allows a pan). `useTouchGesture` (`touch.ts`) puts non-passive
  listeners on the panel; the first move past `PRESS_SLOP` gets `preventDefault` only when
  `claimDrag` says it is the panel's. A mouse keeps the pointer path, captured at engage,
  never at the press.
- `claimDrag` decides once, at the first move past the slop: by axis with `DOMINANCE`; never on `cancelable === false` or a move an inner gesture
  refused; never after `PRESS_MS` held; inside a scroller only when it cannot move that
  way. The scroller is found by computed `overflow-y`, never marked by hand.
- `sheetRelease`: a fling (`FLING` px/ms toward the exit) or a distance (`dismissAt`:
  `DISMISS_PX`, or a third of a short panel), never while flung back.
- A dismissal keeps the offset: the exit keyframes have no `from`; `webcheck` pins both. A
  panel reopened mid-exit is put back by `useSlideSheet`. The exit curve is the arrival's.
- A move is one transform per frame and nothing else: `will-change: transform` from engage
  to the end of the settle, offsets in whole device pixels. A panel stops at open rather
  than growing past it.
- `transition` is held at `none`, never cleared (reduced motion gives every property a
  0.01ms transition).
- A drag begins where the panel is drawn: `hold` reads the computed transform, finishes the
  arrival and cancels a settle.
- The layout gate is a grabber CSS hides (`md:hidden` in `TerminalPanel`), read through
  `offsetParent` per gesture. The docked card never drags.
- The scrim is a grip too, and a tap still closes (Q3.660). A sibling scrim fades with how
  much of the panel is out, and is `touch-none`.
- The click a drag leaves is swallowed for `CLICK_AFTER_DRAG_MS`, reset by the next press,
  so a keyboard's Enter is never eaten.
- Reduced motion: the settle and exit are CSS, zeroed by `index.css`; per move only the
  finger's position is written.
