---
paths:
  - packages/web/src/index.css
  # The sites the cursor ban below names.
  - packages/web/src/ui/PaneHandle.tsx
  - packages/web/src/ui/ImageViewer.tsx
  - packages/web/src/team/views/Table.tsx
  - packages/web/src/ui/bits.tsx
  - packages/web/src/paths.ts
  - packages/web/src/ui/DiffView.tsx
  - packages/web/src/ui/Markdown.tsx
  - packages/web/src/ui/settings/*
  - packages/web/scripts/webcheck.typography.ts
---

## Two families, and what decides which

A system sans in which monospace is reserved. Exactly **two** `font-family` declarations,
both tokens, in `index.css`: `body` at `--font-sans`, `pre, code, kbd` at `--font-mono`.
Every other mono is an explicit `font-mono` at a call site; `webcheck` prints the count, and
no prose restates it. **No web font, ever**: YaHei and Segoe UI cannot be shipped, and a CJK
substitute is 2–4 MB to a phone. Q3.579.

> **A machine-written string a person may retype or compare character by character is
> drawn in mono. A machine-written string that is prose is drawn in sans.**

- **Mono**: paths, ids, keys, a one-time secret, commands, diff bodies, code fences.
- **Sans**: the agent's replies, refusal text, every sentence *about* a path, and a
  person's own message, drawn verbatim in `pre-wrap` (Q3.646).
- **Never both for one fact.** Q3.579, Q3.580.

**A mono run inside a sans line takes the step below it** (mono reads larger at an equal
size). A path in mono is `text-2xs` (`DiffView`'s header). 12px is the floor, so a path is never
what the eye lands on first.

## The scale

Six steps in `index.css`, `--text-2xs` through `--text-xl`, each with its line-height. The
root `font-size` is deliberately unset, so `1rem` stays the reader's. The app lives at
`text-2xs` and `text-xs`; `text-2xl` and `text-3xl` do not exist, by design.

**Under a finger the whole scale is two pixels up** (the owner's word): one `@layer theme`
block under `@media (pointer: coarse)` restates all six steps and line-heights, keyed on the
pointer, never a breakpoint. The two count badges step `h-4` to `h-5`; the one arbitrary size
stays. Q3.662.

- **Every size comes from the scale.** Exactly **one** arbitrary size, `text-[11px]` on the
  installer line in `CommandLine.tsx`, named in the driver's allowlist; a second fails
  `webcheck`.
- **Form controls are exempt, unlayered**: `input, textarea, select` are `max(16px, 1em)`,
  reverted under `@media (pointer: fine)`, because iOS Safari zooms into a smaller field and
  does not zoom back. Unlayered beats Tailwind's utilities without `!important`; on touch
  every field, mono included, is larger than its class says.
- **Never restate a pixel count in a docblock** (`MENU_HEADING`'s once named a size gone);
  argue in steps. The exception is a pixel that is the subject, like iOS's 16px threshold.

## Nothing in this client changes the mouse

No `cursor` declaration and no `cursor-*` utility anywhere in `packages/web/src`, except in the
three files `webcheck` names: the pane separator's `col-resize` (`PaneHandle.tsx`), a table's
column edge (`team/views/Table.tsx`) and the magnifier over a picture in the image viewer
(Q3.752). The owner's rule: no module changes the mouse from its default
(Q3.627). The control answers instead: `.tap`'s 120ms colour transition, `hover:bg-raised` on
rows, `hover:text-fg` on captions. That a `text-muted hover:text-fg` caption at rest is
identified by nothing is a cost no driver can see.

- **A sweep over `src/`, never one file**: an unlayered declaration, other whitespace, a
  utility in a `.tsx` (Tailwind emits from source text) and `style={{ cursor: … }}` all pass
  a regex on `index.css`. `webcheck` walks the list that takes `.css` too; `srcFiles()` is
  `.ts`/`.tsx` only.
- **The class spelling may not appear even in a comment**: Tailwind's scanner reads comments
  and all of `packages/web`, `scripts/` included. Describe the value (`col-resize`,
  `pointer`). The utility arm runs over **raw** source in both authored trees; the
  declaration arm is comment-stripped.
- **The declaration arm is anchored on a cursor value, never `cursor:` alone** (`wire.ts`
  declares `cursor: number`); a control asserts it does not match.
- **`col-resize` is inside the sweep**, its files named in the allow-list; an exception is a
  file somebody adds there.
- **Anchors are out of scope**: real `<a>` elements take the hand from the user agent. The
  claim is about what this app sets.

## A long document, and its measure

`COLUMN` (`ui/bits.tsx`) is the only reading measure: a page of prose takes it, never
`GateCard`'s `max-w-sm` (four fields) or a third width. The body size is stated once, on the
column, and the blocks under it carry rhythm only; `webcheck` pins both halves. A list uses
the transcript's `ml-4 list-disc` / `pl-0.5`, with `space-y-1` rather than `space-y-0.5`.
`legal-pages.md` is the area.

## The caps idiom: two constants, and the label that left them

`text-2xs font-semibold tracking-wider … uppercase` is one idiom with two owners, and **which
one is a colour decision, never a size decision.** Compose layout onto them; never restate
the type.

| Constant | Where | Tone |
|---|---|---|
| `SETTINGS_HEADING` | a named band of anything — a settings group, a plugin's column, a table head | `text-muted` |
| `MENU_HEADING` | inside a popover; carries its own `px-2.5 py-1.5` because it shares a left edge with the rows under it | `text-faint` |

**A field's name is not a heading**: `FIELD_LABEL` (`ui/kit/Field.tsx`) is sentence case,
`text-xs font-medium text-fg` (Q3.685), in the no-colour-appended sweep but not the census.
`SETTINGS_HEADING` labels no field anywhere, the gate included. Its name is narrower than its
reach and stays: `docs/DECISIONS.md` cites the symbol and `docscheck` asserts it.

**The idiom is spelled in `ui/bits.tsx` alone** (Q5.115); a new site composes a constant.

**A colour cannot be appended to one of these**: `` `${SETTINGS_HEADING} text-danger` `` is a
silent no-op, resolved by Tailwind's alphabetical emission, not string order.
`menuRow(align)` closes the same trap, and `webcheck` sweeps the constants for it.

## What is checked

`webcheck.typography.ts`:

1. **Two families, both tokens**: a third `font-family` in `index.css`, or a literal stack,
   fails.
2. **No web font loads**: `@font-face`, `googleapis`, `gstatic`, `.woff` over the stylesheet
   and the HTML shell, comments stripped first (`--font-sans`'s docblock mentions woff2).
3. **Every size is from the scale**, the one exception named in the driver.
4. **Not the landing page**: since its 2026-09-24 rebuild it has its own type (`--sans`,
   `--mono`, a serif, `rem` sizes), so nothing is shared to compare. Q7.133.

**Every sweep carries a floor**: a regex that matches nothing passes silently. Q5.114.
