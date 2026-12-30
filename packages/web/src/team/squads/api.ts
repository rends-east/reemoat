import { ApiError } from "../../http";
import type { AgentAccess } from "../types";
import { authHeader, currentCredential } from "../../cp";
import { call } from "../api";
import type { Brief, ExportPreview, Imported, ImportSource, Routing, Squad, SquadAgentStatus, SquadMember, Taken } from "./types";

export interface SquadBody {
  name?: string;
  description?: string;
  instructions?: string;
  routing?: Routing;
  leaderId?: string;
  emoji?: string | null;
}

export interface NewSquadBody extends SquadBody {
  name: string;
  leaderId: string;
  members?: SquadMember[];
}

export interface SquadApi {
  list(w: string): Promise<Squad[]>;
  /** Archived ones too. */
  get(w: string, s: string): Promise<Squad>;
  create(w: string, body: NewSquadBody): Promise<Squad>;
  patch(w: string, s: string, body: SquadBody): Promise<Squad>;
  archive(w: string, s: string): Promise<void>;
  avatar(w: string, s: string): Promise<Blob>;
  putAvatar(w: string, s: string, image: Blob): Promise<void>;
  deleteAvatar(w: string, s: string): Promise<void>;
  addMember(w: string, s: string, member: SquadMember): Promise<Squad>;
  changeMember(w: string, s: string, member: SquadMember): Promise<Squad>;
  removeMember(w: string, s: string, type: SquadMember["type"], id: string): Promise<Squad>;
  status(w: string, s: string): Promise<SquadAgentStatus[]>;
  briefs(w: string, s: string): Promise<Brief[]>;
  exportPreview(w: string, s: string): Promise<ExportPreview>;
  exportZip(w: string, s: string, taken: Taken): Promise<Blob>;
  importSquad(w: string, source: ImportSource, agentId: string, note: string, access?: AgentAccess): Promise<Imported>;
}

const enc = encodeURIComponent;

export function realSquads(): SquadApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}/squads`;
  const one = (w: string, s: string): string => `${ws(w)}/${enc(s)}`;
  const bytes = async (path: string, init: RequestInit): Promise<Response> => {
    const response = await fetch(`/team/v1${path}`, { ...init, headers: { ...authHeader(currentCredential()), ...init.headers } });
    if (response.ok) return response;
    const refused = ((await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(response.status, refused?.code ?? `http_${response.status}`, refused?.message ?? `HTTP ${response.status}`);
  };
  return {
    list: async (w) => (await call<{ squads: Squad[] }>("GET", ws(w))).squads,
    get: (w, s) => call("GET", one(w, s)),
    create: (w, body) => call("POST", ws(w), body),
    patch: (w, s, body) => call("PATCH", one(w, s), body),
    archive: (w, s) => call("DELETE", one(w, s)),
    avatar: async (w, s) => (await bytes(`${one(w, s)}/avatar`, { cache: "no-cache" })).blob(),
    putAvatar: async (w, s, image) => void (await bytes(`${one(w, s)}/avatar`, { method: "PUT", body: image, headers: { "content-type": "application/octet-stream" } })),
    deleteAvatar: async (w, s) => void (await bytes(`${one(w, s)}/avatar`, { method: "DELETE" })),
    addMember: (w, s, member) => call("POST", `${one(w, s)}/members`, member),
    changeMember: (w, s, member) => call("PATCH", `${one(w, s)}/members`, member),
    removeMember: (w, s, type, id) => call("DELETE", `${one(w, s)}/members?type=${type}&id=${enc(id)}`),
    status: async (w, s) => (await call<{ agents: SquadAgentStatus[] }>("GET", `${one(w, s)}/status`)).agents,
    briefs: async (w, s) => (await call<{ briefs: Brief[] }>("GET", `${one(w, s)}/briefs`)).briefs,
    exportPreview: (w, s) => call("GET", `${one(w, s)}/export-preview`),
    exportZip: async (w, s, taken) => (await bytes(`${one(w, s)}/export`, { method: "POST", body: JSON.stringify(taken), headers: { "content-type": "application/json" } })).blob(),
    importSquad: async (w, source, agentId, note, access = { mode: "private" }) => {
      const path = `${ws(w)}/import`;
      if (!("file" in source)) return call("POST", path, { ...source, agentId, note, access });
      const form = new FormData();
      form.set("file", source.file, source.name);
      form.set("agentId", agentId);
      form.set("note", note);
      form.set("access", JSON.stringify(access));
      return (await bytes(path, { method: "POST", body: form })).json() as Promise<Imported>;
    },
  };
}
