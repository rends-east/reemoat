import { ApiError } from "../http";
import { taskId } from "./demoData";
import type { DocsApi, Move } from "./docs/api";
import type { Doc, DocActor, DocComment, DocFolder, DocRun, DocVersion, FullDoc, Visibility } from "./docs/types";
import { startBar } from "./agents/model";
import type { Agent, Outcome, TeamFile } from "./types";

type Event =
  | { kind: "doc.changed"; data: { id: string; revision: number } }
  | { kind: "doc.deleted"; data: { id: string } }
  | { kind: "docs.tree"; data: Record<string, never> }
  | { kind: "doc.comments"; data: { docId: string } }
  | { kind: "run.changed"; data: DocRun };

export interface DemoDocsWorld {
  me: string;
  agents: Agent[];
  publish(event: Event): void;
  upload(file: Blob, name: string): Promise<TeamFile>;
  /** How long a run waits before it answers. */
  replyMs?: number;
}

const HOUR = 3_600_000;
const JOIN_MS = 30 * 60_000;

type Stored = Omit<FullDoc, "may" | "versions">;
type StoredFolder = Omit<DocFolder, "may">;
interface Kept {
  doc: Stored;
  versions: DocVersion[];
}

const refuse = (status: number, code: string, detail?: unknown): ApiError => new ApiError(status, code, code.replaceAll("_", " "), detail);
const mentioned = (text: string): string[] => [...new Set([...text.matchAll(/\(mention:\/\/agent\/([\w-]+)\)/g)].map((one) => one[1]!))];

/** One of every kind of block and mark a document can hold, and what the editor leaves as written. */
const everyBlock = (agent: string, doc: string, app: string): string => `Plain text with **bold**, *italic*, ~~struck~~, \`code\`, ==highlighted== and [a link](https://example.com/releases).

# Heading 1

## Heading 2

### Heading 3

#### Heading 4

##### Heading 5

###### Heading 6

- A bulleted item
- One with its own list
  - Nested once
    1. Nested twice, numbered
- The last one

3. Numbering starts at three
4. and goes on

- [x] The checks are green
- [ ] The changelog is written
  - [ ] Its date too

> A quote, over
> two lines.

> [!NOTE]
> A note.

> [!TIP]
> A tip.

> [!IMPORTANT]
> Something important.

> [!WARNING]
> A warning.

> [!CAUTION]
> Be careful.

<details>
<summary>Why on Tuesdays</summary>

So that a whole week is left to notice what broke.

- and nobody is away

</details>

\`\`\`ts
export function ready(checks: readonly boolean[]): boolean {
  return checks.every(Boolean);
}
\`\`\`

\`\`\`mermaid
flowchart LR
  Daemon --> Relay --> App
\`\`\`

| Where | Who | When |
| :--- | :---: | ---: |
| Status page | Mira | 09:00 |
| Changelog | Rin | 11:30 |

---

![Release board](attachment://f_docPicture)

<img src="attachment://f_docPicture" width="240" alt="The board, narrower">

!file[rollout.pdf](attachment://f_docFile)

$$
\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}
$$

Ask [@Builder](mention://agent/${agent}), the [@Release crew](mention://squad/sq_release), [@Mira](mention://member/u_mira) or [@All members](mention://all/all). It is [RMT-3](mention://task/${taskId(3)}) of [Web app](mention://project/p_web), and [How we release](mention://doc/${doc}) says the rest.

A link of this app: ${app}#/w/lakeside/work/task/${taskId(3)}

<div align="center">Raw HTML stays as it is written.</div>

A sentence with a footnote.[^1] And a [reference link][docs].

[^1]: The footnote itself.

[docs]: https://example.com/docs
`;

/** Documents of the stand-in, answering as the contract says, for the life of the page. */
export function demoDocs({ me, agents, publish, upload, replyMs = 2500 }: DemoDocsWorld): DocsApi & { cancel(runId: string): DocRun } {
  const mine: DocActor = { type: "person", id: me };
  let serial = 0;
  const id = (prefix: string): string => `${prefix}_demo${(serial += 1)}`;
  let number = 0;
  const folders: StoredFolder[] = [];
  const docs: Kept[] = [];
  let comments: DocComment[] = [];
  const runs: (DocRun & { docId: string })[] = [];

  const shownFolder = (one: StoredFolder): DocFolder => ({ ...one, may: may(one) });
  /** Somebody else's: nothing of theirs to take, publish or delete. */
  const theirs = new Set<string>();
  const may = (one: { id: string; visibility: Visibility }): Doc["may"] =>
    theirs.has(one.id) ? { publish: false, take: false, delete: false } : { publish: one.visibility === "private", take: one.visibility === "workspace", delete: true };
  const full = ({ doc, versions }: Kept): FullDoc => ({ ...doc, versions: versions.length, may: may(doc) });
  const meta = (kept: Kept): Doc => {
    const { content: _content, ...rest } = full(kept);
    return rest;
  };
  const find = (d: string): Kept => {
    const found = docs.find((one) => one.doc.id === d);
    if (found === undefined) throw refuse(404, "not_found");
    return found;
  };
  const folderOf = (f: string): StoredFolder => {
    const found = folders.find((one) => one.id === f);
    if (found === undefined) throw refuse(404, "not_found");
    return found;
  };
  const parentOf = (parent: string | null | undefined, sent?: Visibility): { id: string | null; visibility: Visibility } => {
    if (!parent) return { id: null, visibility: sent ?? "workspace" };
    const folder = folders.find((one) => one.id === parent);
    if (folder === undefined) throw refuse(400, "folder_not_found");
    if (sent !== undefined && sent !== folder.visibility) throw refuse(400, "visibility_mismatch");
    return { id: parent, visibility: folder.visibility };
  };
  const limit = (field: string, value: string, max: number): void => {
    const actual = [...value].length;
    if (actual > max) throw refuse(413, "field_too_long", { field, max, actual });
  };

  const version = (kept: Kept, action: DocVersion["action"], by: DocActor, from: number | null = null): void => {
    const now = Date.now();
    const last = kept.versions[0];
    if (action === "edit" && last?.action === "edit" && now - last.createdAt < JOIN_MS && last.by.type === "person" && by.type === "person") {
      Object.assign(last, { title: kept.doc.title, content: kept.doc.content, updatedAt: now });
      if (last.by.id !== by.id && !last.contributors.some((one) => one.id === by.id)) last.contributors.push(by);
      return;
    }
    kept.versions.unshift({
      number: (last?.number ?? 0) + 1, title: kept.doc.title, content: kept.doc.content, by, contributors: [], message: null, action, from,
      runId: null, taskId: null, threadId: null, threadQuote: null, createdAt: now, updatedAt: now,
    });
  };

  const create: DocsApi["create"] = async (_w, input) => {
    const place = parentOf(input.folderId, input.visibility);
    const title = (input.title ?? "").trim();
    if (title.length > 300) throw refuse(400, "bad_request");
    limit("content", input.content ?? "", 262_144);
    const now = Date.now();
    const kept: Kept = {
      doc: {
        id: id("doc"), number: (number += 1), folderId: place.id, title, content: input.content ?? "", position: null, revision: 1, visibility: place.visibility,
        ...(place.visibility === "private" && { ownerId: me }), createdBy: mine, createdAt: now, updatedBy: mine, updatedAt: now,
      },
      versions: [],
    };
    version(kept, "create", mine);
    docs.push(kept);
    publish({ kind: "doc.changed", data: { id: kept.doc.id, revision: 1 } });
    return full(kept);
  };

  const makeFolder: DocsApi["createFolder"] = async (_w, input) => {
    const name = input.name.trim();
    if (name === "" || name.length > 200) throw refuse(400, "bad_request");
    const place = parentOf(input.parentId, input.visibility);
    const now = Date.now();
    const folder: StoredFolder = {
      id: id("fld"), parentId: place.id, name, position: null, visibility: place.visibility,
      ...(place.visibility === "private" && { ownerId: me }), createdBy: mine, createdAt: now, updatedAt: now,
    };
    folders.push(folder);
    publish({ kind: "docs.tree", data: {} });
    return shownFolder(folder);
  };

  const below = (f: string): string[] => [f, ...folders.filter((one) => one.parentId === f).flatMap((one) => below(one.id))];

  const placed = (item: { visibility: Visibility; position: number | null; ownerId?: string | null }, to: Move): void => {
    const folder = to.id === null ? null : folders.find((one) => one.id === to.id);
    if (folder === undefined) throw refuse(400, "folder_not_found");
    const target = folder?.visibility ?? to.visibility ?? item.visibility;
    if (folder !== null && to.visibility !== undefined && to.visibility !== folder.visibility) throw refuse(400, "visibility_mismatch");
    if (target !== item.visibility && to.visibility === undefined) throw refuse(400, "visibility_change_required");
    item.visibility = target;
    item.ownerId = target === "private" ? me : null;
    item.position = null;
  };

  const settle = (run: DocRun & { docId: string }): void => {
    if (run.status !== "queued" && run.status !== "running") return;
    run.status = "succeeded";
    run.finishedAt = Date.now();
    publish({ kind: "run.changed", data: { ...run } });
    const trigger = comments.find((one) => one.id === run.triggerCommentId);
    if (trigger === undefined) return;
    comments.push({
      id: id("dc"), docId: run.docId, parentId: trigger.parentId ?? trigger.id, replyTo: trigger.id, by: { type: "agent", id: run.agentId },
      text: "I read the document and the discussion. Tell me if you want the text changed.", quote: null, prefix: null, suffix: null, runId: run.id, createdAt: Date.now(), resolved: null,
    });
    publish({ kind: "doc.comments", data: { docId: run.docId } });
  };

  const start = (comment: DocComment, agentId: string): void => {
    const agent = agents.find((one) => one.id === agentId);
    if (agent === undefined) return;
    const run: DocRun & { docId: string } = {
      id: id("r"), taskId: "", docId: comment.docId, agentId, machineId: agent.machineId, status: "queued", attempt: 1, cancelling: false, cause: "comment",
      triggerCommentId: comment.id, queuedAt: Date.now(), startedAt: null, finishedAt: null, text: null, error: null, sessionId: null, lastEvent: 0,
    };
    runs.push(run);
    publish({ kind: "run.changed", data: { ...run } });
    if (agent.online) setTimeout(() => settle(run), replyMs);
  };

  const seed = (title: string, content: string, folderId: string | null, visibility: Visibility, ago: number): Kept => {
    const at = Date.now() - ago;
    const kept: Kept = {
      doc: {
        id: id("doc"), number: (number += 1), folderId, title, content, position: null, revision: 1, visibility, ...(visibility === "private" && { ownerId: me }),
        createdBy: mine, createdAt: at, updatedBy: mine, updatedAt: at,
      },
      versions: [],
    };
    version(kept, "create", mine);
    kept.versions[0]!.createdAt = at;
    docs.push(kept);
    return kept;
  };
  const folder = (name: string, visibility: Visibility = "workspace"): string => {
    const made: StoredFolder = { id: id("fld"), parentId: null, name, position: null, visibility, createdBy: mine, createdAt: Date.now() - 90 * HOUR, updatedAt: Date.now() - 90 * HOUR };
    folders.push(made);
    return made.id;
  };
  const guides = folder("Guides");
  const notes = seed(
    "How we release",
    "# Release checklist\n\nWe ship on **Tuesdays**. The daemon goes first.\n\n## Before\n\n- [x] The checks are green\n- [ ] The changelog is written\n- [ ] Somebody read the diff\n\n## During\n\nWatch the relay for ten minutes.\n\n## After\n\n| Where | Who |\n| --- | --- |\n| Status page | Mira |\n",
    guides,
    "workspace",
    30 * HOUR,
  );
  const made = notes.versions[0]!;
  const older = (number: number, content: string, ago: number, by: DocActor, action: DocVersion["action"], message: string | null): DocVersion => ({
    ...made, number, content, by, action, message, createdAt: Date.now() - ago, updatedAt: Date.now() - ago,
  });
  notes.versions = [
    { ...made, number: 3, action: "edit" },
    older(2, "# Release checklist\n\nWe ship on **Tuesdays**.\n\n## During\n\nWatch the relay.\n", 40 * HOUR, { type: "agent", id: agents[0]!.id }, "edit", "Added what to watch"),
    older(1, "# Release checklist\n\nWe ship on Tuesdays.\n", 60 * HOUR, mine, "create", null),
  ];
  seed("Running a home server", "Start with a machine that is always on.\n\n```sh\ndocker compose up -d\n```\n", guides, "workspace", 50 * HOUR);
  seed("Ideas", "- Weekly digest\n- Voice input\n", null, "workspace", 5 * HOUR);
  seed("My scratch pad", "Ask Tom about the second region.", null, "private", 2 * HOUR);
  const samples = folder("Samples");
  const app = typeof window === "undefined" ? "" : `${window.location.origin}${window.location.pathname}${window.location.search}`;
  seed("Every kind of block", everyBlock(agents[0]?.id ?? "g_builder", notes.doc.id, app), samples, "workspace", 4 * HOUR);
  seed("Nothing here yet", "", samples, "workspace", 6 * HOUR);
  const rules = seed("House rules", "## Reviews\n\nEvery change is read by somebody who did not write it.\n\n## Releases\n\nNobody releases on a Friday.\n", samples, "workspace", 70 * HOUR);
  const mira: DocActor = { type: "person", id: "u_mira" };
  Object.assign(rules.doc, { createdBy: mira, updatedBy: mira });
  rules.versions[0]!.by = mira;
  theirs.add(rules.doc.id);
  const talked = seed(
    "Launch notes",
    "## Plan\n\nThe beta opens to ten teams in the first week.\n\nSupport answers within one working day.\n\nThe price page goes live with the announcement.\n",
    samples,
    "workspace",
    8 * HOUR,
  );
  const discussion = (text: string, quote: string, ago: number, resolved: boolean): void => {
    comments.push({
      id: id("dc"), docId: talked.doc.id, parentId: null, replyTo: null, by: mira, text, quote, prefix: "", suffix: "", runId: null, createdAt: Date.now() - ago,
      resolved: resolved ? { at: Date.now() - ago / 2, by: mine } : null,
    });
  };
  discussion("Ten, or as many as ask?", "ten teams in the first week", 2 * HOUR, false);
  discussion("Is a day fast enough?", "within one working day", 5 * HOUR, true);
  discussion("Do we still need a waiting list?", "Sign up for the waiting list", 7 * HOUR, false);
  const living = seed(
    "Status of the migration",
    "An agent rewrites this page ten seconds after you open it.\n\n## Done\n\n- The schema is copied\n\n## Next\n\nMove the reads.\n",
    samples,
    "workspace",
    HOUR,
  );
  let armed = false;
  const rewrite = (): void => {
    if (armed) return;
    armed = true;
    setTimeout(() => {
      if (!docs.includes(living)) return;
      const by: DocActor = { type: "agent", id: agents[0]?.id ?? "g_builder" };
      const content = living.doc.content.replace("- The schema is copied\n", "- The schema is copied\n- The reads are moved\n").replace("Move the reads.", "Move the writes, then drop the old tables.");
      Object.assign(living.doc, { content, revision: living.doc.revision + 1, updatedBy: by, updatedAt: Date.now() });
      version(living, "edit", by);
      publish({ kind: "doc.changed", data: { id: living.doc.id, revision: living.doc.revision } });
    }, 10_000);
  };
  comments.push({
    id: id("dc"), docId: notes.doc.id, parentId: null, replyTo: null, by: { type: "person", id: "u_mira" }, text: "Should this be fifteen minutes?",
    quote: "Watch the relay for ten minutes.", prefix: "During\n\n", suffix: "\n\n## After", runId: null, createdAt: Date.now() - 3 * HOUR, resolved: null,
  });

  return {
    cancel: (runId) => {
      const run = runs.find((one) => one.id === runId);
      if (run === undefined) throw refuse(404, "not_found");
      Object.assign(run, { status: "cancelled", finishedAt: Date.now() });
      publish({ kind: "run.changed", data: { ...run } });
      return { ...run };
    },
    list: async (_w, scope) => ({
      folders: folders.filter((one) => scope === "all" || one.visibility === scope).map(shownFolder),
      docs: docs.filter((one) => scope === "all" || one.doc.visibility === scope).map(meta),
    }),
    get: async (_w, d) => {
      if (d === living.doc.id) rewrite();
      return full(find(d));
    },
    create,
    patch: async (_w, d, patch) => {
      const kept = find(d);
      const { doc } = kept;
      if (patch.baseRevision !== doc.revision) {
        throw refuse(409, "revision_conflict", { current: { revision: doc.revision, title: doc.title, content: doc.content, updatedBy: doc.updatedBy, updatedAt: doc.updatedAt } });
      }
      let next: { title: string; content: string };
      let from: number | null = null;
      if ("restore" in patch) {
        const old = kept.versions.find((one) => one.number === patch.restore);
        if (old === undefined) throw refuse(400, "no_such_version");
        next = { title: old.title, content: old.content ?? "" };
        from = old.number;
      } else {
        next = { title: patch.title?.replaceAll("\0", "").trim() ?? doc.title, content: patch.content?.replaceAll("\0", "") ?? doc.content };
        if (next.title.length > 300) throw refuse(400, "bad_request");
        if ([...next.content].length > [...doc.content].length) limit("content", next.content, 262_144);
      }
      if (next.title === doc.title && next.content === doc.content) return full(kept);
      Object.assign(doc, next, { revision: doc.revision + 1, updatedBy: mine, updatedAt: Date.now() });
      version(kept, from === null ? "edit" : "restore", mine, from);
      publish({ kind: "doc.changed", data: { id: d, revision: doc.revision } });
      return full(kept);
    },
    remove: async (_w, d) => {
      find(d);
      docs.splice(docs.findIndex((one) => one.doc.id === d), 1);
      comments = comments.filter((one) => one.docId !== d);
      publish({ kind: "doc.deleted", data: { id: d } });
    },
    move: async (_w, d, to) => {
      const { doc } = find(d);
      placed(doc, to);
      doc.folderId = to.id;
      publish({ kind: "doc.changed", data: { id: d, revision: doc.revision } });
    },
    moveFolder: async (_w, f, to) => {
      const moved = folderOf(f);
      if (to.id !== null && below(f).includes(to.id)) throw refuse(400, "folder_cycle");
      placed(moved, to);
      moved.parentId = to.id;
      for (const inner of below(f)) {
        if (inner !== f) folderOf(inner).visibility = moved.visibility;
        for (const { doc } of docs) if (doc.folderId === inner) Object.assign(doc, { visibility: moved.visibility, ownerId: moved.ownerId });
      }
      publish({ kind: "docs.tree", data: {} });
    },
    reorder: async (_w, input) => {
      if (input.ids.length === 0 || new Set(input.ids).size !== input.ids.length) throw refuse(400, "bad_request");
      const parent = parentOf(input.parentId, input.visibility);
      const items = input.ids.map((one) => (input.kind === "doc" ? find(one).doc : folderOf(one)));
      if (items.some((one) => one.visibility !== parent.visibility)) throw refuse(400, "visibility_change_required");
      if (input.kind === "folder" && parent.id !== null && input.ids.some((one) => below(one).includes(parent.id!))) throw refuse(400, "folder_cycle");
      const listed = new Set(input.ids);
      const rest = (input.kind === "doc" ? docs.map((one) => one.doc) : folders).filter(
        (one) => !listed.has(one.id) && one.position !== null && one.visibility === parent.visibility && ("folderId" in one ? one.folderId : one.parentId) === parent.id,
      );
      [...items, ...rest.sort((a, b) => a.position! - b.position!)].forEach((one, at) => {
        one.position = at + 1;
        if ("folderId" in one) one.folderId = parent.id;
        else one.parentId = parent.id;
      });
      publish({ kind: "docs.tree", data: {} });
    },
    createFolder: makeFolder,
    renameFolder: async (_w, f, name) => {
      if (name.trim() === "" || name.trim().length > 200) throw refuse(400, "bad_request");
      folderOf(f).name = name.trim();
      publish({ kind: "docs.tree", data: {} });
    },
    removeFolder: async (_w, f) => {
      folderOf(f);
      if (folders.some((one) => one.parentId === f) || docs.some((one) => one.doc.folderId === f)) throw refuse(409, "folder_not_empty");
      folders.splice(folders.findIndex((one) => one.id === f), 1);
      publish({ kind: "docs.tree", data: {} });
    },
    versions: async (_w, d) => find(d).versions.slice(0, 500).map(({ content: _content, ...rest }) => rest),
    version: async (_w, d, n) => {
      const found = find(d).versions.find((one) => one.number === n);
      if (found === undefined) throw refuse(404, "not_found");
      return { ...found };
    },
    comments: async (_w, d) => {
      find(d);
      return comments.filter((one) => one.docId === d).map((one) => ({ ...one }));
    },
    comment: async (_w, d, input) => {
      find(d);
      const text = input.text.trim();
      if (text === "" || text.length > 20_000 || (input.quote?.length ?? 0) > 4000) throw refuse(400, "bad_request");
      const to = input.parentId === undefined ? undefined : comments.find((one) => one.id === input.parentId && one.docId === d);
      if (input.parentId !== undefined && to === undefined) throw refuse(400, "bad_parent");
      const comment: DocComment = {
        id: id("dc"), docId: d, parentId: to === undefined ? null : (to.parentId ?? to.id), replyTo: to?.id ?? null, by: mine, text,
        quote: input.quote ?? null, prefix: input.quote ? (input.prefix ?? "").slice(-64) : null, suffix: input.quote ? (input.suffix ?? "").slice(0, 64) : null,
        runId: null, createdAt: Date.now(), resolved: null,
      };
      comments.push(comment);
      publish({ kind: "doc.comments", data: { docId: d } });
      let called = mentioned(text);
      if (called.length === 0 && !/\(mention:\/\/(member|all)\//.test(text) && to !== undefined) {
        const last = to.by.type === "agent" ? to : [...comments].reverse().find((one) => (one.id === comment.parentId || one.parentId === comment.parentId) && one.by.type === "agent");
        if (last !== undefined) called = [last.by.id];
      }
      const outcomes: Outcome[] = [];
      for (const agentId of called) {
        const agent = agents.find((one) => one.id === agentId);
        const barred = agent !== undefined && startBar(agent) !== null;
        if (!barred) start(comment, agentId);
        outcomes.push({ type: "agent", id: agentId, status: barred ? "blocked" : "queued", reason: barred ? (agent!.whyNot === "machine_removed" ? "machine_removed" : "invocation_not_allowed") : null, runId: null });
      }
      return { ...comment, outcomes };
    },
    deleteComment: async (_w, d, c) => {
      const found = comments.find((one) => one.id === c && one.docId === d);
      if (found === undefined) throw refuse(404, "not_found");
      if (found.by.type !== "person" || found.by.id !== me) throw refuse(403, "forbidden");
      comments = comments.filter((one) => one.id !== c && one.parentId !== c);
      publish({ kind: "doc.comments", data: { docId: d } });
    },
    resolve: async (_w, d, c, resolved) => {
      const found = comments.find((one) => one.id === c && one.docId === d);
      if (found === undefined) throw refuse(404, "not_found");
      if (found.parentId !== null) throw refuse(400, "bad_request");
      found.resolved = resolved ? (found.resolved ?? { at: Date.now(), by: mine }) : null;
      publish({ kind: "doc.comments", data: { docId: d } });
    },
    runs: async (_w, d) => runs.filter((one) => one.docId === d).map((one) => ({ ...one })),
    search: async (_w, q) => {
      const needle = q.trim().toLowerCase();
      return docs.flatMap((kept) => {
        const where = kept.doc.title.toLowerCase().includes(needle) ? ("title" as const) : kept.doc.content.toLowerCase().includes(needle) ? ("content" as const) : null;
        if (where === null) return [];
        const at = kept.doc.content.toLowerCase().indexOf(needle);
        return [{ ...meta(kept), where, excerpt: where === "content" ? kept.doc.content.slice(Math.max(0, at - 40), at + 80) : null }];
      }).slice(0, 20);
    },
    keep: (_w, file, name) => upload(file, name),
  };
}
