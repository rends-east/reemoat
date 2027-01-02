# @reemoat/ui

reemoat's own kit: tokens, layout, text and the parts every screen of the team page is built from. Private; only `packages/web` uses it; it imports nothing of it. The gallery is `packages/web/kit.html` (dev only).

## The laws
1. A part has no margin. A distance between two things belongs to the part that holds both (`Stack`, `Inline`, `Page`, `Section`, `Panel`…).
2. A screen writes no distance, size, colour, border, radius, shadow or type. It picks parts and says what is in them.
3. No `<button>`, `<input>`, `<textarea>`, `<table>`, `<h1>`…`<h6>` outside the kit.
4. A need no part meets is a new part or a new prop here, never a local class.
5. A part takes no `className` and no `style`.

`webcheck.ui.ts` counts what screens still write against laws 2 and 3; `webcheck.ui-space.ts` holds every distance in this package to the scale below.

## Distances
The name is what is written in code; what a distance is FOR decides which, never the eye.

| Name | px | For |
|---|---|---|
| `2xs` | 4 | icon to text in a button; lines of tags; a label and its field; rows of a dense list; a heading and its rows in a panel |
| `xs` | 8 | inside compact things (badge, chip, menu row, panel row, table cell); neighbours of one group; a title and its content; a mark and its text |
| `s` | 16 | the common padding (cards, buttons); paragraphs; fields of a form; a phone's sides; blocks of a side panel |
| `m` | 24 | inside large cards and dialogs; between logical groups; the first block under a page's header |
| `l` | 32 (40) | between large blocks inside a section; a page's sides on a tablet (40 on a desktop, from 1280); sections below 1024 |
| `xl` | 48 | between sections of a page on a desktop (from 1024); the foot of a page from 640 |
| `2xl` | 64 | between chapters of a long page |
| `3xl` | 80 | above and below what stands alone on an empty page |

12 (the sides of a text field and of a small button) and 2 (a focus ring's offset) live inside the kit only, each in a named list with its reason. Control height 32 (`sm`) or 36 (`md`), 44 under a finger; rows 32 dense, 44 normal, 8 above and below the text of a row of more lines. Radius 6 marks, 10 controls and rows, 14 cards and layers.

## Grounds
Five, each with one job: `ink` the frame, rail and side panel; `page` the page, its header and properties; `surface` what lies on a page (cards, tables, fields, composers) and every layer; `sunken` a hollow (a board's column, code, a track); `raised` hover, chosen, chips. Light: `ink` and `page` are one #f2f2f2, `surface` #ffffff, `sunken` #e9e9e9, `raised` #e3e3e3, `edge` #dadada. Dark: #1f1e1d, #262624, #30302e, #1f1e1d, #3d3d3a, edge #474642. A share of a colour is never a ground.

## Standards the kit keeps
Belonging (the distance from a block to the next is at least twice the largest distance inside it, measured on painted text; an action stands with its own thing, "Try again" 4 under its notice and the next notice 16 or more below; equal above and below). Nested corners (outer = inner + padding). Targets 44 × 44 under a finger, 8 between two that are not one group. Contrast WCAG 2.2 AA in both palettes; a state is never told by colour alone. Focus ring 2 with 2 off, never cut. Keys by the WAI-ARIA practices; Enter sends a form. Text: 1.5 line height, 60 to 75 characters a line, figures `tabular-nums` at the right, sentence case, what is cut has its whole text in `title`. One main act in a view. Every control has rest, hover, pressed, focus, off, busy, invalid; an error stands under its field and is bound by `aria-describedby`; busy keeps the width; over 300 ms a skeleton of the same height. Motion 120 to 200 ms, opacity and transform only, none under reduced motion. Layout changes at 640, 1024, 1280.

## Parts
- Layout: `Stack`, `Inline` (`gap`, `controls`), `Grow`, `Divider`, `Page` (24 above, 32 below on a phone and 48 from 640, sides 16/32/40, blocks 16 apart, sections 32 apart and 48 from 1024; `width` text, wide, full), `PageHeader` (48), `Section`, `Split`, `Trail`.
- Panel: `Panel`, `PanelSection`, `PanelRow`, `PanelTabs`, `PanelNote`… (the 240 column; one grid).
- Things: `Card` (16, `large` 24), `List` (`box`, `plain`) and `ListRow` (`aside`, `menu`, `lead`), `Table`, `Properties` and `Prop`, `Empty`, `Notice`, `Skeleton`, `Stat`, `Link`, `More`.
- Controls: `Button`, `IconButton`, `Field`, `Input`, `TextArea`, `SearchInput`, `NumberInput`, `Checkbox`, `Radio`, `Switch`, `Tabs`, `Pill`, `Pick`, `FilePick`, `CopyButton`, `Form`.
- Layers: `Popover`, `ActionMenu`, `RowActions`, `MoreMenu`, `Dialog`, `Confirm`, `Toast`, `Tooltip`.
- Marks: `Text`, `Badge`, `Chip`, `Face`, `Dot`, `Kbd`, `Icon`, `Spinner`, `ProgressBar`, `ProgressRing`.

## Colours
Three colours of the owner's, pink (`#D262AF`, dark `#E67AC3`: what waits for you), slate `#272C33` (the main button, words, the menu's counts) and blue `#3F67EE` (on and chosen, what goes on); plum `#733760` only for "In review" and lime `#C6DE50` only in the charts, stretched into ramps of the steps a role spends (`--pink-*`, `--lime-*`, `--slate-*`, `--blue-*`, `--plum-*`, plain custom properties in `tokens.css`). No class names a step; a **role** has the class, and a role is a step in each palette.

| Role | Says | Light / dark |
|---|---|---|
| `act`, `on-act`, `act-hover`, `act-press` | press: the one main button of a view is a box, the kit's near-black with white words 600, no line (dark turned round: near-white with `#141414`); every other act is words | `#272c33`, `#fff`, `#343a41`, `#484e56` / `#f5f7f9`, `#141414`, `#e4e7eb`, `#d3d7dc` |
| `fill`, `fill-press` | iOS tells a thing from its ground by a ground, not a line: fields, quiet buttons, chips, notices; translucent, so right on every ground; the line is back only under `prefers-contrast: more` | `rgb(118 124 133 / .15)`, `.24` / `.28`, `.40` |
| `count`, `on-count` | the round count in the left menu and on the burger: how many are unread, always a figure | slate 900, white / slate 600, white |
| `mark`, `mark-fill`, `on-mark-fill` | it waits for you: the unread dot (`mark`, pink `#d262af`, dark `#e67ac3`), and a count in a list (`mark-fill` deep pink `#b84795` with white figures 12/700, `on-mark-fill`); small marks only, at the end of a line, and a dot and a count never stand in one row | pink |
| `live`, `live-ink`, `live-soft`, `link` | it goes on: a working agent, "In progress", progress, links | blue 500, 600, 100 / blue 500, 300, 900 |
| `focus` | the focus ring, 3:1 on every ground | blue 500 / `#6f91ff` |
| `brand`, `on-brand`, `brand-hover`, `brand-press` | on and chosen: a switch that is on, a tick, a radio, the chosen day, a tab's line, progress | blue `#3f67ee`, white, `#3559d6`, `#2f4fc0` / `#6f91ff`, `#141414`, `#8aa6ff`, `#5f85ff` |
| `brand-soft`, `today`, `agent` | the ground of a selected card or a place to drop; today (today and chosen is `brand`); the ground of an agent's face or emoji tile (a person's face stays grey) | blue 100, `#dfe8ff`, `#dfe8ff` / blue 900, `#26345f`, `#26345f` |
| `wait`, `wait-soft`, `wait-mark` | only "In review" (its badge and its status mark) | plum 700, 100, 600 / `#db93c2`, `#341a2b`, plum 400 |
| `danger` | it failed; this destroys (words and small marks) | `#b6372b` / `#fb9a92` |
| `danger-solid`, `-hover`, `-press` | the ground of a full Delete button, white words | `#d94a4a`, `#cd4040`, `#bd3838` in both |

The one main button of a view has one shape everywhere (across the column, 44 high, words 15/600, in a page's foot, a dialog and a confirmation alike; the words that act stand under it at the right) and one of two looks, a dark box with white words that leads on (Next, New task, Open) or a deep pink one (`finish`, `#c9379a`, white words) that keeps what was filled in and ends the chain (Save, Create); no other part takes `finish`; every other act is words (`fg` 600, or `muted`). Lime is the charts' alone (`series-3`); what waits for you is a small pink dot at the end of the line, and a count in a list is deep pink with white figures. Blue: a working agent, progress, links and the focus ring. Slate: words and what is chosen; in the dark palette it is the card itself. Plum: only "In review". Red: only what failed and what destroys.

Checked in `webcheck.ui-colours.ts`: every role on every ground it stands on in both palettes (text 4.5, marks and edges 3), the distance of `act`, `live`, `mark`, `wait` and `danger` from one another (OKLab, ΔE × 100, not under 12; a colour-blind eye's in the same unit, floor 10 as the contract asks, the shortfalls named in the check), and no hex outside `tokens.css`. The gallery's page Colours prints the contrast of each pair live, in either palette.

## One main act a view
- **One `primary` a view**, off or not: a page with its side columns is a view, an open dialog is a view, a popover is not (its acts are `secondary`). Many views have none. All others step down: `secondary` (an edge), `quiet`, the `…` menu.
- **Which one:** a question that waits for you, then the next step, then making or saving, then sending. While a question stands over a composer, Answer is main and Send `secondary`; where the header has it, the forms inside save with `secondary`; an empty page has it in `Empty`.
- **Where:** last at the right (a dialog's foot, a header); on a phone full width on top, Cancel under it. Importance is the look, never the size: one row, one height. A header shows the main act and two more by name, the rest in `…`.
- **What destroys** is `danger`, never `primary`, never the default: `Confirm danger` opens with the focus on Cancel. What can be undone is not asked about: it is done and a toast offers Undo.
- **Off is neutral:** raised ground, faint words, no brand and no opacity. Busy keeps the brand and the width.
- **Words** say what happens ("Create task"), not "OK" or "Done"; a menu group has icons in all rows or none, and what destroys is last. `tools/primary.mjs` counts `data-main` on every page of the demo.

## Corners
One place, `tokens.css`: `rounded-capsule` (buttons, search, segments, counts), `rounded-sheet` 20 (cards that hold rows, dialogs, sheets), `rounded-tile` 14 (board cards, notices, menus, popovers), `rounded-field` 12 (a lone field). A thing inside a rounded thing has a smaller corner than what holds it.

## What stays while the rest scrolls floats; it is not glued
A foot's button, a composer or comment box, a bar of a selection, a jump-to-the-end button, a day's heading, a toast: each is a shape, and a shape that stays floats (the part is `Float`; nobody writes `sticky bottom-*` or `fixed bottom-*` by hand).
1. **16 to the edge it stands at**, the window's or the pane's: below, and at the sides too when it is not as wide as its column. On a phone the larger of 16 and the safe area (`max(1rem, env(safe-area-inset-bottom))`); with a keyboard open, 8 above it.
2. **16 to what scrolls beneath**, over which the content fades into the ground (a gradient from `transparent` to the ground it lies on). No hairline and no shadow at the shape's edge, no half letter that touches it.
3. **Between the shape and the edge only the ground is seen**, never a strip of content that passes below it.
4. **Nothing jumps**: afloat and at rest it is as high and as wide, and at rest it has the column's own step (16) on both sides. Its ground and its fade are drawn outside its box and take no room.
5. **Nothing hides under it**: the scroller has a `scroll-padding` of its height plus 32, so that a field in focus, a found word or a new message comes into view above it, and at the very end the last thing stands 16 above it.
6. **A frame is not a shape**: a page header, a panel head, a table's head and a status line run from edge to edge, stand at the edge and have a hairline. With a corner it floats; running through it is a frame; nothing is half of each.
