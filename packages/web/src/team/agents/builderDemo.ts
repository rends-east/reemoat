import { ApiError } from "../../http.js";
import type { BuilderApi, BuilderDraft, BuilderSession, BuilderTold } from "./builder.js";

export interface BuilderDemoDeps {
  machines: () => Promise<readonly { id: string; online: boolean; mine: boolean }[]>;
  skills: () => Promise<readonly { id: string; name: string }[]>;
  taken: () => readonly string[];
  emojis: () => readonly string[];
  /** A chat in no list, whose answers `talk` gives. */
  open: (talk: (text: string, done: (kind: "message" | "stopped", text: string) => void) => () => void, seeded: [string, string][]) => string;
  drop: (chatId: string) => void;
  tell: (told: BuilderTold) => void;
  id: (prefix: string) => string;
  stepMs: number;
}

const EMOJI = ["🦊", "🦉", "🐝", "🐼", "🐸", "🐨", "🐳", "🦋"];

/** The stand-in's builder: one scripted answer that fills the draft in two steps, and a refusal of keys. */
export function demoBuilder(deps: BuilderDemoDeps): BuilderApi {
  const sessions = new Map<string, BuilderSession>();
  const find = (id: string): BuilderSession => {
    const found = sessions.get(id);
    if (found === undefined) throw new ApiError(404, "not_found", "There is no such draft");
    return found;
  };
  const ready = async (machineId: string): Promise<void> => {
    const machine = (await deps.machines()).find((one) => one.id === machineId);
    if (machine === undefined || !machine.mine) throw new ApiError(404, "machine_not_found", "That machine has not connected here");
    if (!machine.online) throw new ApiError(409, "machine_offline", "the machine is offline");
  };
  const tell = (session: BuilderSession, fields: NonNullable<BuilderDraft["fields"]>): void => {
    if (!sessions.has(session.id)) return;
    session.draft = { fields: { ...session.draft?.fields, ...fields } };
    session.updatedAt = Date.now();
    deps.tell({ sessionId: session.id, fields });
  };
  const talk = (session: () => BuilderSession) => (text: string, done: (kind: "message" | "stopped", text: string) => void): (() => void) => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (times: number, work: () => void): void => void timers.push(setTimeout(work, deps.stepMs * times));
    session().last = { text, author: "person", at: Date.now() };
    if (/password|api key|token|secret/i.test(text)) {
      later(1, () => done("message", "I do not take keys or passwords. They go in the agent's settings, once it is made."));
    } else {
      later(1, () => {
        const names = deps.taken();
        const name = names.includes("Change reader") ? "Change reader 2" : "Change reader";
        tell(session(), { name, description: "Reads changes before they merge and says what breaks." });
      });
      later(2, async () => {
        const skills = await deps.skills();
        tell(session(), {
          instructions: "Read the whole change before saying anything. Look for what breaks and what is missing a check. Leave formatting alone.",
          starters: [{ label: "Read a change", text: "Read the latest change and say what breaks." }],
          skills: skills.slice(0, 1).map((one) => one.id),
        });
      });
      later(3, () => done("message", "I drafted an agent that reads changes before they merge. Look over the form and press Create agent when it fits."));
    }
    return () => timers.forEach(clearTimeout);
  };
  const add = (machineId: string, harness: string, model: string | null, draft: BuilderDraft | null, seeded: [string, string][], age: number): BuilderSession => {
    let made: BuilderSession | null = null;
    const chatId = deps.open(talk(() => made!), seeded);
    const last = seeded.at(-1);
    made = {
      id: deps.id("b"), chatId, machineId, harness, model, title: "", createdAt: Date.now() - age, updatedAt: Date.now() - age,
      last: last === undefined ? null : { text: last[1], author: "agent", at: Date.now() - age }, draft,
    };
    sessions.set(made.id, made);
    return made;
  };
  add("m_studio", "claude", null, { fields: { name: "Release notes", description: "Writes what changed, for people.", instructions: "Group by added, changed and fixed." } }, [["Write our release notes from what was merged", "I drafted an agent that writes the notes. Say if the tone should differ."]], 3 * 3_600_000);
  add("m_attic", "kimi", null, { fields: { name: "Night sorter" } }, [["Sort what came in overnight", "Should it only label, or also assign?"]], 2 * 86_400_000);

  return {
    list: async () => structuredClone([...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt)),
    create: async (_w, input) => {
      await ready(input.machineId);
      return structuredClone(add(input.machineId, input.harness, input.model ?? null, null, [], 0));
    },
    putDraft: async (_w, id, draft) => {
      const session = find(id);
      session.draft = structuredClone(draft);
      session.updatedAt = Date.now();
    },
    patch: async (_w, id, patch) => {
      const session = find(id);
      await ready(patch.machineId);
      Object.assign(session, patch, { model: null, updatedAt: Date.now() });
      return structuredClone(session);
    },
    remove: async (_w, id) => {
      const session = find(id);
      sessions.delete(id);
      deps.drop(session.chatId);
    },
    suggestEmoji: async () => EMOJI.find((one) => !deps.emojis().includes(one)) ?? EMOJI[0]!,
  };
}
