import { ApiError } from "../../http";
import type { Project } from "../types";
import type { CheckinApi } from "./api";
import type { Checkin, CheckinView } from "./types";

interface World {
  projects: Project[];
  chat(agentId: string, title: string, projectId: string): Promise<string>;
  changed(projectId: string): void;
}

const HOUR = 3_600_000;
const RUN_MS = 3_000;
const BLANK: Checkin = { enabled: false, seconds: 14_400, daily: null, instructions: "", chatId: null, state: "off", pauseReason: null, nextAt: null, lastAt: null, lastOutcome: null, lastNote: null };

export function demoCheckins({ projects, chat, changed }: World): { api: CheckinApi; greet(projectId: string): Promise<void> } {
  const held = new Map<string, CheckinView>([
    ["p_daemon", {
      checkin: { ...BLANK, enabled: true, state: "on", seconds: 86_400, daily: { time: "09:00", timezone: "Europe/Berlin" }, chatId: "c_demo", nextAt: Date.now() + 14 * HOUR, lastAt: Date.now() - 10 * HOUR, lastOutcome: "reported" },
      status: "reported",
      summary: "Two tasks wait for your review, and the reconnect fix has been in progress since yesterday.",
    }],
  ]);
  const of = (id: string): CheckinView => held.get(id) ?? { checkin: BLANK, status: "idle" };
  const lead = (id: string): string | null => {
    const project = projects.find((one) => one.id === id);
    return project?.leadType === "agent" ? project.leadId : null;
  };
  const put = (id: string, view: CheckinView): CheckinView => {
    held.set(id, view);
    changed(id);
    return view;
  };
  const chatOf = async (id: string): Promise<string> => of(id).checkin.chatId ?? chat(lead(id)!, projects.find((one) => one.id === id)!.name, id);

  return {
    greet: async (id) => {
      if (lead(id) === null || of(id).checkin.chatId !== null) return;
      put(id, { ...of(id), checkin: { ...of(id).checkin, chatId: await chatOf(id) } });
    },
    api: {
      read: async (_w, id) => of(id),
      change: async (_w, id, patch) => {
        if (lead(id) === null && patch.enabled !== false) throw new ApiError(400, "bad_request", "this project has no lead agent");
        const chatId = patch.enabled === true ? await chatOf(id) : of(id).checkin.chatId;
        const next = { ...of(id).checkin, ...patch, chatId };
        const state = next.enabled ? "on" : "off";
        const pauseReason = patch.enabled === undefined ? next.pauseReason : null;
        const nextAt = next.enabled ? Date.now() + next.seconds * 1000 : null;
        return put(id, { ...of(id), checkin: { ...next, state: pauseReason !== null && next.enabled ? "paused" : state, pauseReason, nextAt } });
      },
      run: async (_w, id) => {
        if (of(id).checkin.chatId === null) throw new ApiError(403, "checkin_forbidden", "not yours");
        if (of(id).status === "running") return of(id);
        const started = put(id, { ...of(id), status: "running", checkin: { ...of(id).checkin, lastAt: Date.now(), lastOutcome: "triggered", lastNote: null } });
        setTimeout(() => put(id, { ...of(id), status: "silent", checkin: { ...of(id).checkin, lastOutcome: "silent", lastNote: "Nothing is stuck." } }), RUN_MS);
        return started;
      },
    },
  };
}
