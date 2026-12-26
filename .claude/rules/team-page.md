---
paths:
  - packages/web/src/team/**
  - packages/web/team.html
  - packages/web/scripts/webcheck.team*.ts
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
