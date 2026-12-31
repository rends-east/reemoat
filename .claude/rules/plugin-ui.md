---
paths:
  - packages/web/src/plugins.ts
  - packages/web/src/pluginArchive.ts
  - packages/web/src/ui/PluginView.tsx
  - packages/web/src/ui/PluginConsent.tsx
  - packages/web/src/team/machine/Plugins.tsx
---

**The browser's half**: what it draws, what it refuses to draw, where a plugin is
installed from, what somebody agreed to. `plugins.md` is the daemon's half and owns the
view vocabulary (tones, `PluginOpen`). Under all of it: the browser executes nothing a
plugin author wrote; a plugin sends a description and this app draws it. Q1.613.

## Drawing

- **Every narrowing in `plugins.ts` fails open** (`compatibility.md` rule 2): an unknown
  block is dropped, an unknown field kind becomes a text input that still round-trips,
  nothing throws. Q3.448.
- **A clamp is said out loud, and a substitution is a clamp.** `ClampedView` carries
  `clamped` (too large) and `substituted` (not a shape this daemon knows: an unrecognised
  `kind`, a field with no `key`, a form with no `action`), or fail-open hides the
  author's mistake. An absent `kind` is a default, not a substitution.
- **Nothing is drawn before the plugin has answered**: no skeleton, no optimistic row, no
  locally applied action. Q3.449.
- A field's `help` sits outside its `<label>`, or every word of it opens the control.
- **A plugin's `select` is `Dropdown`, never a native `<select>`**: the field variant,
  named by a `Field` label beside it (Q3.684), drawing a value outside the options as
  itself. `webcheck` asserts the element's absence across `src/`, comments stripped.
  Q3.463.
- **A settings pane is narrower than a screen** (`text`/`notice`/`form`; a box, a switch,
  a dropdown), and the browser narrows too: an action's answer arrives under an id that
  never says which pane pressed it, so only the component drawing the pane can.
  `password` becoming a visible box is intended — `plugin_data` is plaintext. `notice` is
  load-bearing (a plugin with no screen has no other channel for a failure), so its tone
  is asserted on both sides. `open` lives on a row, so a settings pane links nowhere and
  its links become prose. Q3.460.

## Where each thing lives

- **The team page's machine screen holds the whole client**: `team/machine/Plugins.tsx` lists what
  that machine has, switches, removes (confirmed, it takes `plugin_data`), installs from a file or
  from `owner/name@commit`, and draws a plugin's settings pane under its row.

## What somebody agreed to

- **Nothing is sent until somebody has read what the plugin asks for**; a disclosure
  after install is not consent. The archive is read twice, in two languages, unshared
  (`packages/web` may not import `src/`): `pluginArchive.ts` walks tar.gz and zip in the
  browser, bounded at the daemon's unpacked ceiling and DOM-free; `pnpm client plugin
  install` unpacks with the daemon's hardened path, prints the same list and waits on a
  TTY (`--yes`; a non-interactive stdin proceeds).
- **Neither reader validates or guesses.** They read leniently and the daemon refuses on
  arrival. An unreadable archive says so, and the way past is a separate, named press,
  never an outright refusal.
- `contributes.hooks` is disclosed beside the scopes, not with the contributions: a
  hooks-only plugin asks no scope and still receives every session's title, agent,
  workspace and every permission raised.
- An unknown scope falls through to its raw identifier. `PLUGIN_SCOPE_TEXT` is
  exhaustive over `PluginScope` (adding one is a compile error), read through
  `Record<string, string>` for a manifest's strings.
- `PluginConsent.tsx` is the disclosure in one copy, drawn by both ways in.

## Layout

| File | Holds |
|---|---|
| `packages/web/src/plugins.ts` | Every client decision about a plugin: the fail-open narrowings, `consentBroken`, `pluginFailure`. DOM-free |
| `packages/web/src/ui/PluginView.tsx` | The five blocks, drawn with `bits.tsx` |
| `packages/web/src/team/machine/Plugins.tsx` | A machine's plugins: list, switch, remove, install, settings pane |

## Easy to undo by accident

- Plugin form keys are untrusted: keep `Object.create(null)` in `seedForm` and `Object.hasOwn` in `PluginView`, or a `__proto__` key crashes the render.
- `PluginView` seeds a form once per mount: do not key or re-seed it by content, or every plugin refresh wipes what the person is typing.
