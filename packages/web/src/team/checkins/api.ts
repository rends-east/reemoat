import { call } from "../api";
import type { CheckinPatch, CheckinView } from "./types";

export interface CheckinApi {
  read(w: string, projectId: string): Promise<CheckinView>;
  change(w: string, projectId: string, patch: CheckinPatch): Promise<CheckinView>;
  run(w: string, projectId: string): Promise<CheckinView>;
}

export function realCheckins(): CheckinApi {
  const at = (w: string, p: string, rest = ""): string => `/workspaces/${encodeURIComponent(w)}/projects/${encodeURIComponent(p)}/checkin${rest}`;
  return {
    read: (w, p) => call("GET", at(w, p)),
    change: (w, p, patch) => call("PUT", at(w, p), patch),
    run: (w, p) => call("POST", at(w, p, "/run"), {}),
  };
}

export const leadChat = (api: CheckinApi, w: string, projectId: string): Promise<string | null> =>
  api.read(w, projectId).then((view) => view.checkin.chatId, () => null);
