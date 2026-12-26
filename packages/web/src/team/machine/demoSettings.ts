import type { SessionResponse } from "../session/connection";
import type { MachineSettingsView, PluginSummary, SystemInfo } from "../../wire";

interface Held {
  systems: SystemInfo[];
  plugins: PluginSummary[];
  settings: MachineSettingsView;
  signIn: { id: string; system: string; phase: "waiting" | "done" | "failed"; openUrl: string; expiresAt: number; message: string | null; account: string | null } | null;
  note: string;
}

const system = (id: string, displayName: string, apiType: string, extra: Partial<SystemInfo> = {}): SystemInfo => ({
  id, displayName, apiType, routable: true, protocols: [apiType], nativeHarness: null, loginVia: null, models: [], keySet: false, keyUpdatedAt: null, ...extra,
});

const plugin = (id: string, name: string, extra: Partial<PluginSummary> = {}): PluginSummary => ({
  id, name, version: "1.2.0", description: null, scopes: [], net: [], contributes: { screen: null, settings: false, actions: [], hooks: [], harnesses: [], systems: [], classifiers: [] },
  enabled: true, state: "running", failure: null, installedAt: Date.now() - 86_400_000, updatedAt: Date.now() - 86_400_000, ...extra,
});

const fresh = (): Held => ({
  systems: [
    system("openrouter", "OpenRouter", "openai", { keySet: true, keyUpdatedAt: Date.now() - 86_400_000, models: [{ id: "glm", name: "GLM" }, { id: "qwen", name: "Qwen" }] }),
    system("anthropic", "Anthropic", "anthropic", { nativeHarness: "claude", loginVia: "claude" }),
    system("chatgpt", "ChatGPT", "openai", { signIn: null }),
  ],
  plugins: [
    plugin("standup", "Standup notes", { contributes: { ...plugin("", "").contributes, settings: true, actions: [{ id: "save", title: "Save", on: "screen" }] } as PluginSummary["contributes"] }),
    plugin("broken", "Tracker", { state: "failed", failure: "The plugin stopped as it started.\nError: no token", enabled: true }),
  ],
  settings: { idleReleaseMinutes: 60, runCommands: true, runCommandsLocked: false },
  signIn: null,
  note: "Yesterday's sessions",
});

/** The stand-in daemons' answers for a machine's settings; null for a path that is not one of them. */
export function demoSettings(): (machine: string, path: string, init: { method: string; body?: string }) => SessionResponse | null {
  const machines = new Map<string, Held>();
  const ok = (body: unknown, status = 200): SessionResponse => ({ status, ok: status < 300, json: async () => body });
  const refuse = (status: number, code: string, message: string): SessionResponse => ok({ error: { code, message } }, status);

  return (machine, path, init) => {
    const [, head = "", second = "", third = ""] = path.split("/");
    if (!["systems", "plugins", "settings", "peers"].includes(head)) return null;
    let held = machines.get(machine);
    if (held === undefined) machines.set(machine, (held = fresh()));
    const body = (): Record<string, unknown> => (typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {});

    if (head === "peers") return ok({ links: [], messaging: { policy: body()["messaging"] !== false, isolated: body()["isolated"] === true, env: true, policyAt: Date.now() } });
    if (head === "settings") {
      if (init.method === "PATCH") held.settings = { ...held.settings, ...(body() as Partial<MachineSettingsView>) };
      return ok({ settings: held.settings });
    }
    if (head === "systems") {
      if (second === "") return ok({ systems: held.systems });
      const run = held.signIn;
      if (second === "sign-in") {
        if (run === null || run.id !== third) return refuse(404, "sign_in_not_found", "no such sign-in");
        if (init.method === "DELETE") return (held.signIn = null), ok({ abandoned: true });
        if (path.endsWith("/redirect")) {
          run.phase = "done";
          run.account = "you@example.com";
          const found = held.systems.find((one) => one.id === run.system)!;
          Object.assign(found, { keySet: true, signIn: { account: run.account, at: Date.now() } });
        }
        return ok({ signIn: run });
      }
      const found = held.systems.find((one) => one.id === second);
      if (found === undefined) return refuse(404, "system_not_found", "no such provider");
      if (third === "sign-in") return ok({ signIn: (held.signIn = { id: "si_1", system: found.id, phase: "waiting", openUrl: "https://example.com/sign-in", expiresAt: Date.now() + 600_000, message: null, account: null }) }, 201);
      if (init.method === "DELETE") Object.assign(found, { keySet: false, keyUpdatedAt: null }, found.signIn === undefined ? {} : { signIn: null });
      else Object.assign(found, { keySet: true, keyUpdatedAt: Date.now() });
      return ok({ saved: true, system: found.id });
    }

    if (second === "") {
      if (init.method !== "POST") return ok({ plugins: held.plugins, api: 3 });
      const made = plugin("uploaded", "Uploaded plugin");
      held.plugins = [...held.plugins.filter((one) => one.id !== made.id), made];
      return ok({ plugin: made, replaced: null }, 201);
    }
    if (second === "source") {
      const made = plugin("fetched", "Fetched plugin");
      held.plugins = [...held.plugins.filter((one) => one.id !== made.id), made];
      return ok({ plugin: made, replaced: null }, 201);
    }
    const found = held.plugins.find((one) => one.id === second);
    if (init.method === "DELETE") return (held.plugins = held.plugins.filter((one) => one !== found)), ok({ removed: found !== undefined });
    if (found === undefined) return refuse(404, "plugin_not_found", "no such plugin");
    if (third === "state") {
      found.enabled = body()["enabled"] === true;
      found.state = found.enabled ? "running" : "stopped";
      found.failure = null;
      return ok({ plugin: found });
    }
    if (third === "actions") {
      held.note = String((body()["form"] as Record<string, unknown> | null)?.["title"] ?? held.note);
      return ok({ result: { kind: "toast", text: "Saved.", tone: "default" } });
    }
    return ok({ result: { kind: "view", view: { title: null, refreshMs: null, blocks: [{ type: "form", action: "save", submit: "Save", fields: [{ key: "title", label: "Note title", kind: "text", value: held.note }] }] } } });
  };
}
