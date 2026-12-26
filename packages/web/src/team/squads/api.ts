import { call } from "../api";
import type { Brief, Routing, Squad, SquadAgentStatus, SquadMember } from "./types";

export interface SquadBody {
  name?: string;
  description?: string;
  instructions?: string;
  routing?: Routing;
  leaderId?: string;
}

export interface SquadApi {
  list(w: string): Promise<Squad[]>;
  /** Archived ones too. */
  get(w: string, s: string): Promise<Squad>;
  create(w: string, body: SquadBody & { name: string; leaderId: string }): Promise<Squad>;
  patch(w: string, s: string, body: SquadBody): Promise<Squad>;
  archive(w: string, s: string): Promise<void>;
  addMember(w: string, s: string, member: SquadMember): Promise<Squad>;
  changeMember(w: string, s: string, member: SquadMember): Promise<Squad>;
  removeMember(w: string, s: string, type: SquadMember["type"], id: string): Promise<Squad>;
  status(w: string, s: string): Promise<SquadAgentStatus[]>;
  briefs(w: string, s: string): Promise<Brief[]>;
}

const enc = encodeURIComponent;

export function realSquads(): SquadApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}/squads`;
  const one = (w: string, s: string): string => `${ws(w)}/${enc(s)}`;
  return {
    list: async (w) => (await call<{ squads: Squad[] }>("GET", ws(w))).squads,
    get: (w, s) => call("GET", one(w, s)),
    create: (w, body) => call("POST", ws(w), body),
    patch: (w, s, body) => call("PATCH", one(w, s), body),
    archive: (w, s) => call("DELETE", one(w, s)),
    addMember: (w, s, member) => call("POST", `${one(w, s)}/members`, member),
    changeMember: (w, s, member) => call("PATCH", `${one(w, s)}/members`, member),
    removeMember: (w, s, type, id) => call("DELETE", `${one(w, s)}/members?type=${type}&id=${enc(id)}`),
    status: async (w, s) => (await call<{ agents: SquadAgentStatus[] }>("GET", `${one(w, s)}/status`)).agents,
    briefs: async (w, s) => (await call<{ briefs: Brief[] }>("GET", `${one(w, s)}/briefs`)).briefs,
  };
}
