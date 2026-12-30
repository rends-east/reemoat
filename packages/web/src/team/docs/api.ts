import type { Outcome } from "../types";
import { call } from "../api";
import type { TeamFile } from "../types";
import { readFile } from "../files";
import { ApiError } from "../../http";
import type { Doc, DocComment, DocFolder, DocRun, DocScope, DocVersion, FoundDoc, FullDoc, Visibility } from "./types";

export interface NewDoc {
  title?: string;
  content?: string;
  folderId?: string | null;
  visibility?: Visibility;
}

export type DocPatch = { baseRevision: number; title?: string; content?: string } | { baseRevision: number; restore: number };

export interface Move {
  id: string | null;
  visibility?: Visibility;
}

export interface NewDocComment {
  text: string;
  parentId?: string;
  quote?: string;
  prefix?: string;
  suffix?: string;
}

export interface DocsApi {
  list(w: string, scope: DocScope): Promise<{ folders: DocFolder[]; docs: Doc[] }>;
  get(w: string, d: string): Promise<FullDoc>;
  create(w: string, input: NewDoc): Promise<FullDoc>;
  patch(w: string, d: string, patch: DocPatch): Promise<FullDoc>;
  remove(w: string, d: string): Promise<void>;
  move(w: string, d: string, to: Move): Promise<void>;
  moveFolder(w: string, f: string, to: Move): Promise<void>;
  reorder(w: string, input: { kind: "doc" | "folder"; parentId: string | null; visibility?: Visibility; ids: string[] }): Promise<void>;
  createFolder(w: string, input: { name: string; parentId?: string | null; visibility?: Visibility }): Promise<DocFolder>;
  renameFolder(w: string, f: string, name: string): Promise<void>;
  removeFolder(w: string, f: string): Promise<void>;
  versions(w: string, d: string): Promise<DocVersion[]>;
  version(w: string, d: string, n: number): Promise<DocVersion>;
  comments(w: string, d: string): Promise<DocComment[]>;
  /** `outcomes` is what became of the agents it called, told to its writer. */
  comment(w: string, d: string, input: NewDocComment): Promise<DocComment & { outcomes?: Outcome[] }>;
  deleteComment(w: string, d: string, c: string): Promise<void>;
  resolve(w: string, d: string, c: string, resolved: boolean): Promise<void>;
  runs(w: string, d: string): Promise<DocRun[]>;
  search(w: string, q: string, signal: AbortSignal): Promise<FoundDoc[]>;
  /** A file kept for documents: never swept, attached to nothing. */
  keep(w: string, file: Blob, name: string): Promise<TeamFile>;
}

const enc = encodeURIComponent;

export function realDocs(headers: () => Record<string, string>): DocsApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}`;
  const one = (w: string, d: string): string => `${ws(w)}/docs/${enc(d)}`;
  const folder = (w: string, f: string): string => `${ws(w)}/doc-folders/${enc(f)}`;
  return {
    list: (w, scope) => call("GET", `${ws(w)}/docs?scope=${scope}`),
    get: (w, d) => call("GET", one(w, d)),
    create: (w, input) => call("POST", `${ws(w)}/docs`, input),
    patch: (w, d, patch) => call("PATCH", one(w, d), patch),
    remove: (w, d) => call("DELETE", one(w, d)),
    move: (w, d, to) => call("POST", `${one(w, d)}/move`, { folderId: to.id, visibility: to.visibility }),
    moveFolder: (w, f, to) => call("POST", `${folder(w, f)}/move`, { parentId: to.id, visibility: to.visibility }),
    reorder: (w, input) => call("POST", `${ws(w)}/docs/reorder`, input),
    createFolder: (w, input) => call("POST", `${ws(w)}/doc-folders`, input),
    renameFolder: (w, f, name) => call("PATCH", folder(w, f), { name }),
    removeFolder: (w, f) => call("DELETE", folder(w, f)),
    versions: async (w, d) => (await call<{ versions: DocVersion[] }>("GET", `${one(w, d)}/versions`)).versions,
    version: (w, d, n) => call("GET", `${one(w, d)}/versions/${n}`),
    comments: async (w, d) => (await call<{ comments: DocComment[] }>("GET", `${one(w, d)}/comments`)).comments,
    comment: async (w, d, input) => {
      const answer = await call<{ comment: DocComment; outcomes?: Outcome[] }>("POST", `${one(w, d)}/comments`, input);
      return { ...answer.comment, ...(answer.outcomes !== undefined && { outcomes: answer.outcomes }) };
    },
    deleteComment: (w, d, c) => call("DELETE", `${one(w, d)}/comments/${enc(c)}`),
    resolve: (w, d, c, resolved) => call("POST", `${one(w, d)}/comments/${enc(c)}/${resolved ? "resolve" : "reopen"}`, {}),
    runs: async (w, d) => (await call<{ runs: DocRun[] }>("GET", `${one(w, d)}/runs`)).runs,
    search: async (w, q, signal) => (await call<{ docs: FoundDoc[] }>("GET", `${ws(w)}/docs/search?q=${enc(q)}`, undefined, {}, signal)).docs,
    keep: async (w, file, name) => {
      const response = await fetch(`/team/v1${ws(w)}/files?name=${enc(name)}&doc=1`, { method: "POST", headers: { ...headers(), "content-type": "application/octet-stream" }, body: file });
      const parsed = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      const made = response.ok ? readFile(parsed) : null;
      if (made === null) throw new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`);
      return made;
    },
  };
}
