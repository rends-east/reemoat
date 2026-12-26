import { call } from "../api";
import { ApiError } from "../../http";
import type { Conflict, Imported, Skill, SkillBody, SkillFull, SkillLink, SkillSnapshot, SkillVersion, Visibility } from "./types";

export interface ImportOptions {
  conflict: Conflict;
  visibility: Visibility;
  people: string[];
}

export interface SkillApi {
  list(w: string): Promise<Skill[]>;
  get(w: string, id: string): Promise<SkillFull>;
  create(w: string, body: SkillBody): Promise<SkillFull>;
  patch(w: string, id: string, body: SkillBody): Promise<SkillFull>;
  putFile(w: string, id: string, file: { path: string; content: string; baseRevision?: number }): Promise<SkillFull>;
  deleteFile(w: string, id: string, fileId: string, baseRevision: number): Promise<SkillFull>;
  remove(w: string, id: string): Promise<void>;
  versions(w: string, id: string): Promise<SkillVersion[]>;
  version(w: string, id: string, n: number): Promise<SkillVersion & SkillSnapshot>;
  restore(w: string, id: string, n: number): Promise<SkillFull>;
  importZip(w: string, archive: Blob, options: ImportOptions): Promise<Imported>;
  importUrl(w: string, url: string, options: ImportOptions): Promise<Imported>;
  /** Reads the skill again from the address it came from. */
  refresh(w: string, id: string): Promise<SkillFull & { skipped: Imported["skipped"] }>;
  links(w: string, agentId: string): Promise<SkillLink[]>;
  give(w: string, agentId: string, skillIds: string[]): Promise<SkillLink[]>;
  take(w: string, agentId: string, skillId: string): Promise<void>;
  enable(w: string, agentId: string, skillId: string, enabled: boolean): Promise<SkillLink>;
  accept(w: string, agentId: string, skillId: string, content: number): Promise<SkillLink>;
}

const enc = encodeURIComponent;

export function realSkills(auth: () => Record<string, string>): SkillApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}/skills`;
  const one = (w: string, id: string): string => `${ws(w)}/${enc(id)}`;
  const given = (w: string, a: string): string => `/workspaces/${enc(w)}/agents/${enc(a)}/skills`;
  return {
    list: async (w) => (await call<{ skills: Skill[] }>("GET", ws(w))).skills,
    get: (w, id) => call("GET", one(w, id)),
    create: (w, body) => call("POST", ws(w), body),
    patch: (w, id, body) => call("PATCH", one(w, id), body),
    putFile: (w, id, file) => call("PUT", `${one(w, id)}/files`, file),
    deleteFile: (w, id, fileId, base) => call("DELETE", `${one(w, id)}/files/${enc(fileId)}?baseRevision=${base}`),
    remove: (w, id) => call("DELETE", one(w, id)),
    versions: async (w, id) => (await call<{ versions: SkillVersion[] }>("GET", `${one(w, id)}/versions`)).versions,
    version: (w, id, n) => call("GET", `${one(w, id)}/versions/${n}`),
    restore: (w, id, n) => call("POST", `${one(w, id)}/versions/${n}/restore`, {}),
    importZip: async (w, archive, options) => {
      const query = new URLSearchParams({ on_conflict: options.conflict, visibility: options.visibility });
      if (options.visibility === "members" && options.people.length > 0) query.set("visibleTo", options.people.join(","));
      const response = await fetch(`/team/v1${ws(w)}/import?${query}`, { method: "POST", headers: { ...auth(), "content-type": "application/zip" }, body: archive });
      const parsed = (await response.json().catch(() => null)) as (Imported & { error?: { code?: string; message?: string } }) | null;
      if (!response.ok || parsed === null) throw new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`);
      return parsed;
    },
    importUrl: (w, url, { conflict, visibility, people }) =>
      call("POST", `${ws(w)}/import`, { url, on_conflict: conflict, visibility, ...(visibility === "members" && { people }) }),
    refresh: (w, id) => call("POST", `${one(w, id)}/refresh`, {}),
    links: async (w, a) => (await call<{ links: SkillLink[] }>("GET", given(w, a))).links,
    give: async (w, a, skillIds) => (await call<{ links: SkillLink[] }>("POST", `${given(w, a)}/add`, { skillIds })).links,
    take: (w, a, s) => call("DELETE", `${given(w, a)}/${enc(s)}`),
    enable: (w, a, s, enabled) => call("PUT", `${given(w, a)}/${enc(s)}/enabled`, { enabled }),
    accept: (w, a, s, content) => call("PUT", `${given(w, a)}/${enc(s)}/accept`, { content }),
  };
}
