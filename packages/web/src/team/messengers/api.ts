import { call } from "../api";
import type { AccountLink, Bot, Conversation, Messengers, SigninStart, SigninState } from "./types";

export interface MessengersApi {
  list(w: string): Promise<Messengers>;
  connect(w: string, agentId: string, kind: string, keys: Record<string, string>): Promise<Bot>;
  setGroups(w: string, botId: string, groups: boolean): Promise<Bot>;
  disconnect(w: string, botId: string): Promise<void>;
  code(w: string, botId: string): Promise<{ code: string; expiresAt: number }>;
  links(w: string): Promise<AccountLink[]>;
  unlink(w: string, linkId: string): Promise<void>;
  conversations(w: string, botId: string): Promise<Conversation[]>;
  forget(w: string, botId: string, id: string): Promise<void>;
  signin(w: string, agentId: string, kind: string, region: string | null): Promise<SigninStart>;
  signinState(w: string, signinId: string): Promise<SigninState>;
  verify(w: string, signinId: string, code: string): Promise<void>;
  cancel(w: string, signinId: string): Promise<void>;
}

const enc = encodeURIComponent;

export function realMessengers(): MessengersApi {
  const at = (w: string, rest = ""): string => `/workspaces/${enc(w)}/messengers${rest}`;
  const signins = (w: string, s: string, rest = ""): string => at(w, `/signins/${enc(s)}${rest}`);
  return {
    list: (w) => call("GET", at(w)),
    connect: (w, agentId, kind, keys) => call("POST", at(w), { agentId, kind, keys }),
    setGroups: (w, b, groups) => call("PATCH", at(w, `/${enc(b)}`), { groups }),
    disconnect: (w, b) => call("DELETE", at(w, `/${enc(b)}`)),
    code: (w, b) => call("POST", at(w, `/${enc(b)}/code`), {}),
    links: async (w) => (await call<{ links: AccountLink[] }>("GET", at(w, "/links"))).links,
    unlink: (w, l) => call("DELETE", at(w, `/links/${enc(l)}`)),
    conversations: async (w, b) => (await call<{ conversations: Conversation[] }>("GET", at(w, `/${enc(b)}/conversations`))).conversations,
    forget: (w, b, t) => call("DELETE", at(w, `/${enc(b)}/conversations/${enc(t)}`)),
    signin: (w, agentId, kind, region) => call("POST", at(w, "/signins"), { agentId, kind, ...(region !== null && { region }) }),
    signinState: (w, s) => call("GET", signins(w, s)),
    verify: (w, s, code) => call("POST", signins(w, s, "/verify"), { code }),
    cancel: (w, s) => call("DELETE", signins(w, s)),
  };
}
