---
paths:
  - packages/web/src/team/**
  - packages/web/team.html
  - packages/web/scripts/webcheck.team*.ts
  - packages/web/src/ui/ErrorBoundary.tsx
---

## The team server's page

**One `TeamStore`, made outside React** in `main.tsx`, so that StrictMode's double mount does not open two feeds.
Components read it through `useApp`.

**It talks to the server only through `TeamClient`** (`api.ts`). The demo (`?demo=1`, `demo*.ts`) is a second
implementation: a new method goes in both.

**The feed is the source of change.** `feed.ts` takes exactly the next number: a repeat is skipped and a gap drops the
socket and asks again from the last one. 4403 and 4404 end it, 4409 (role changed) and 4410 (rows no longer kept) read everything again. Do not patch
state from a second stream.

**`apply.ts` changes what is held for an event; `store.apply` also tells the boxes** (inbox, chat, views, docs,
automations, git) and reloads lists that events only name. A new feed kind needs one of the two, or the page stays stale.
`hidden` changes nothing.

**What an action answers is applied at once** and the feed says it again, so applying must be safe twice.

**Addresses are hashes**: `#/w/<slug>/<section>/<page>/<id>`, parsed in `route.ts`. To add a page: a `href` entry there, a
branch in `App.tsx`, its name for the title, and the check in `App.tsx` that bars it from roles that may not have it. Take
the right from `rightsOf`, and remember the server decides: hiding a page is not access control.

**The page's content policy is `script-src 'self'`** (`front.ts`): no inline script, no other origin.

**What returns from outside is read before anything else** (`main.tsx`): app sign-in codes and code host setup values are
taken out of the address into memory.

**`title` is drawn by the page itself** (`shell/Tooltips.tsx`, mouse only), so write `title` as usual and build no hint of
your own. It stands under its element; inside `data-tips="right"` (the rail) it stands at the right.

**One look.** Lists of things are the kit's `Table`, never cards; the acts on a row are its "…" (`RowActions`, or
`MoreMenu` in a header), what destroys stands last after a line and asks. A thing's page is its text at the left and its
properties as rows at the right (`task/PropRow.tsx` with `QuietPick` and `DayField`), an unset one under "Add". A native
date field appears nowhere; a moment is `DayTime.tsx`.

**A task's menu is written once**: `board/menuOfTask.ts` holds the rows and `board/useBatch.tsx` the asking, for the card,
the row and the bar of a selection. A field that may start a run belongs in `TRIED_FIRST` (`board/select.ts`), or many
tasks start agents without a question.

**What a press changed is taken back by `board/undo.ts`, never by a page**: it holds the tasks before and after, sends back
only the fields that still stand as the press left them, and always with `start: false`. A new door that changes a task goes
through it, or its notice has no `Undo`.

**A right press belongs to the kit's `useRowMenus`**: a row that has three dots already has it.

**Whose is an agent and whose is its machine are two questions** (Q1.669): `agent.owner` may change and start it, the
machine's owner sees its folder and its limits. A folder is offered only where they are one person.

**A dialog is `Modal` or `board/Sheet.tsx`, both on `dialog.ts`**, which takes the focus, keeps Tab inside and gives the
focus back to the "…" it was opened from.

**What saves itself goes through `useAutosave`** (`settings/kit.tsx`), except where two fields only mean something
together (quiet hours): those have Save.

## Easy to undo by accident

- `team/App.tsx` draws no page while the address names a workspace that is not open: its pages would read and write the open one under the other's address.
- `aboutSaver` chains its saves: do not send them in parallel, or an older text lands after a newer one and is what stays stored.
- `BuilderPage` sends draft PUTs one at a time and saves again after a change it is told of; drop either and an older form overwrites a newer one.
- `AccountPage` reads the address after minting a key with its failure caught: an uncaught one loses the key that is shown only once.
- `putBack` in account `Settings.tsx` drops the typed value of the row being reset, or the next Save writes the old value back.
- The weekday toggle in `automation/Fields.tsx` keeps the last day on: an empty week reads as every day and the autopilot runs daily.
- `ChatBox` remembers drafts already taken into an input: without `taken`, a read answered before their removal brings them back and they are sent twice.
- `DocSession` in `docs/save.ts` adopts the server's title and content after a save: keeping its own text resends for ever what the server rewrites.
- The editor's `picture` view fetches only the workspace's own attachments: loading a remote `src` tells that address's owner who is reading.
- `useHeldAddress` listens to `popstate` in capture, not `hashchange`: the route is read between the two and unsaved pages are gone before the question.
- `ErrorBoundary` reloads the document rather than navigating: the caught error is never cleared, so a route change leaves the person stuck on it.
