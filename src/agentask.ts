import { choiceNamed, modelNamed } from "@reemoat/board";
import type { AgentId } from "./acp/agents.js";
import type { AgentRouting } from "./acp/systems.js";
import type { AgentConfigOption } from "./events.js";
import type { AgentCliChoice, SessionRuntime } from "./runtime/types.js";
import { isAuthRequiredMessage, Session } from "./session.js";

export const MAX_ASK_PROMPT_BYTES = 8 * 1024;

export const MAX_ASK_OUTPUT_BYTES = 16 * 1024;

export const ASK_TIMEOUT_MS = 120_000;

export const MAX_CONCURRENT_ASKS = 2;

export const SLOT_WAIT_MS = 120_000;

export const MODELS_TTL_MS = 10 * 60_000;

const MODEL_NAMES_IN_REFUSAL = 8;

function modelOptionOf(session: Session): AgentConfigOption | null {
  return session.modelOption;
}

function cancelled(signal: AbortSignal): AgentAskError {
  const reason: unknown = signal.reason;
  const detail =
    reason instanceof Error && reason.message.length > 0 ? reason.message : "nobody is waiting for this any more";
  return new AgentAskError("model_cancelled", detail);
}

function stopIfGone(signal: AbortSignal | undefined): void {
  if (signal !== undefined && signal.aborted) throw cancelled(signal);
}

export class AgentAskError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AgentAskError";
  }
}

export interface AgentModelChoice {
  id: string;
  name: string;
  description: string | null;
  group: string | null;
}

export interface AgentCapabilities {
  models: AgentModelChoice[];
  routing: AgentRouting | null;
  cli: AgentCliChoice | null;
}

export function sameCli(a: AgentCliChoice | null, b: AgentCliChoice | null): boolean {
  if (a === null || b === null) return a === b;
  return a.path === b.path && a.version === b.version && a.source === b.source;
}

export interface AgentCapabilityReader {
  capabilities(agent: AgentId, signal?: AbortSignal, queue?: boolean): Promise<AgentCapabilities>;
}

export interface AgentAskAnswer {
  text: string;
  agent: AgentId;
}

export interface AgentAskOptions {
  runtime: SessionRuntime;
  cwd: string;
  timeoutMs?: number;
}

export class AgentAskRuns {
  private readonly live = new Set<Session>();
  private readonly starting = new Set<Promise<unknown>>();
  private readonly models_ = new Map<AgentId, { at: number; answer: AgentCapabilities }>();
  private capsGeneration = 0;
  private readonly capsInFlight = new Map<AgentId, Promise<AgentCapabilities>>();
  private stopped = false;

  constructor(private readonly options: AgentAskOptions) {}

  private reserved = 0;

  get inFlight(): number {
    return this.live.size + this.starting.size + this.reserved;
  }

  private readonly waiting = new Set<() => void>();

  private freed(): void {
    if (this.waiting.size === 0) return;
    const woken = [...this.waiting];
    this.waiting.clear();
    for (const wake of woken) wake();
  }

  async ask(agent: AgentId, prompt: string, model?: string, signal?: AbortSignal, effort?: string): Promise<AgentAskAnswer> {
    if (Buffer.byteLength(prompt, "utf8") > MAX_ASK_PROMPT_BYTES) {
      throw new AgentAskError("model_prompt_too_large", `a prompt may be at most ${MAX_ASK_PROMPT_BYTES} bytes`);
    }
    if (prompt.trim().length === 0) {
      throw new AgentAskError("model_prompt_empty", "there is nothing to ask");
    }
    const chosen = (model ?? "").trim();

    stopIfGone(signal);

    const session = await this.claim(agent);
    try {
      stopIfGone(signal);
      if (chosen.length > 0) await this.choose(session, agent, chosen);
      if (effort !== undefined) await this.chooseEffort(session, effort);
      return { text: await this.collect(session, prompt, signal), agent };
    } finally {
      await this.release(session);
    }
  }

  private async admit(agent: AgentId, queue: boolean): Promise<void> {
    const until = Date.now() + SLOT_WAIT_MS;
    if (this.stopped) {
      throw new AgentAskError("model_unavailable", "this daemon is shutting down");
    }
    const availability = await this.options.runtime.availability();
    const found = availability.find((one) => one.id === agent);
    if (found === undefined) {
      throw new AgentAskError("model_agent_unknown", `this machine has no agent called ${agent}`);
    }
    if (!found.available) {
      throw new AgentAskError(
        "model_agent_unavailable",
        found.hint ?? `${found.displayName} is not installed on this machine`,
      );
    }
    if (found.loggedIn === false) {
      throw new AgentAskError(
        "model_agent_signed_out",
        `${found.displayName} is installed but not signed in on this machine`,
      );
    }

    for (;;) {
      if (this.inFlight < MAX_CONCURRENT_ASKS) {
        this.reserved += 1;
        return;
      }
      if (!queue || Date.now() >= until) {
        throw new AgentAskError(
          "model_busy",
          `this machine is already running ${MAX_CONCURRENT_ASKS} model requests`,
        );
      }
      await new Promise<void>((resolve) => {
        const wake = (): void => {
          clearTimeout(timer);
          this.waiting.delete(wake);
          resolve();
        };
        const timer = setTimeout(wake, Math.max(0, until - Date.now()));
        timer.unref?.();
        this.waiting.add(wake);
      });
      if (this.stopped) {
        throw new AgentAskError("model_unavailable", "this daemon is shutting down");
      }
    }
  }

  private async claim(agent: AgentId, queue = false): Promise<Session> {
    await this.admit(agent, queue);

    let started: Promise<Session>;
    try {
      started = this.start(agent);
      this.starting.add(started);
    } finally {
      this.reserved -= 1;
      this.freed();
    }
    let session: Session;
    try {
      session = await started;
    } finally {
      this.starting.delete(started);
      this.freed();
    }
    this.live.add(session);
    return session;
  }

  private async release(session: Session): Promise<void> {
    await session.dispose().catch(() => {
    });
    this.live.delete(session);
    this.freed();
  }

  async models(agent: AgentId, signal?: AbortSignal): Promise<AgentModelChoice[]> {
    return (await this.capabilities(agent, signal)).models;
  }

  async capabilities(agent: AgentId, signal?: AbortSignal, queue = false): Promise<AgentCapabilities> {
    const held = this.models_.get(agent);
    if (held !== undefined && Date.now() - held.at < MODELS_TTL_MS) {
      if (signal?.aborted === true) return held.answer;
      const cli = await this.options.runtime.agentCli(agent);
      const still = this.models_.get(agent) === held;
      if (still && sameCli(held.answer.cli, cli)) return held.answer;
      if (still) this.models_.delete(agent);
    }

    const running = this.capsInFlight.get(agent);
    if (running !== undefined) return running;

    stopIfGone(signal);

    const run = this.readCapabilities(agent, queue);
    this.capsInFlight.set(agent, run);
    try {
      return await run;
    } finally {
      this.capsInFlight.delete(agent);
    }
  }

  forget(agent?: AgentId): void {
    this.capsGeneration += 1;
    if (agent === undefined) this.models_.clear();
    else this.models_.delete(agent);
  }

  private async readCapabilities(agent: AgentId, queue: boolean): Promise<AgentCapabilities> {
    const generation = this.capsGeneration;
    const session = await this.claim(agent, queue);
    try {
      const option = modelOptionOf(session);
      const models =
        option === null
          ? []
          : option.choices.map((one) => ({
              id: one.value,
              name: one.name,
              description: one.description,
              group: one.group,
            }));
      const answer: AgentCapabilities = {
        models,
        routing: await session.routing(),
        cli: await this.options.runtime.agentCli(agent),
      };
      if (generation === this.capsGeneration) this.models_.set(agent, { at: Date.now(), answer });
      return answer;
    } finally {
      void this.release(session);
    }
  }

  private async choose(session: Session, agent: AgentId, model: string): Promise<void> {
    const option = modelOptionOf(session);
    if (option === null) {
      throw new AgentAskError("model_not_selectable", `${agent} does not offer a choice of model on this machine`);
    }
    const value = modelNamed(option.choices, model);
    if (value === null) {
      const names = option.choices.map((one) => one.value);
      const shown = names.slice(0, MODEL_NAMES_IN_REFUSAL).join(", ");
      const rest = names.length > MODEL_NAMES_IN_REFUSAL ? `, and ${names.length - MODEL_NAMES_IN_REFUSAL} more` : "";
      throw new AgentAskError(
        "model_unknown",
        `${agent} has no model called ${JSON.stringify(model)}${names.length === 0 ? "" : ` — it offers ${shown}${rest}`}`,
      );
    }
    await session.setConfigOption(option.id, value);
  }

  private async chooseEffort(session: Session, effort: string): Promise<void> {
    const option = session.agentConfig.options.find((one) => one.category === "thought_level" && one.kind === "select");
    const value = option === undefined ? null : choiceNamed(option.choices, effort);
    if (option !== undefined && value !== null && option.value !== value) await session.setConfigOption(option.id, value);
  }

  private async start(agent: AgentId): Promise<Session> {
    try {
      return await Session.start({
        agent,
        cwd: this.options.cwd,
        runtime: this.options.runtime,
        permissions: () => Promise.resolve({ outcome: { outcome: "cancelled" } }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isAuthRequiredMessage(message)) {
        throw new AgentAskError("model_agent_signed_out", message);
      }
      throw new AgentAskError("model_failed", message);
    }
  }

  private async collect(session: Session, prompt: string, signal?: AbortSignal): Promise<string> {
    const budget = this.options.timeoutMs ?? ASK_TIMEOUT_MS;
    const deadline = new Promise<never>((_, reject) => {
      const timer = setTimeout(
        () => reject(new AgentAskError("model_timeout", `no answer within ${Math.round(budget / 1000)}s`)),
        budget,
      );
      timer.unref?.();
    });

    const read = async (): Promise<string> => {
      let text = "";
      let bytes = 0;
      for await (const event of session.prompt(prompt)) {
        if (event.type === "error") throw new AgentAskError("model_failed", event.message);
        if (event.type !== "text" || event.role !== "agent" || event.thought) continue;
        bytes += Buffer.byteLength(event.text, "utf8");
        if (bytes > MAX_ASK_OUTPUT_BYTES) {
          throw new AgentAskError(
            "model_too_large",
            `that agent answered with more than ${MAX_ASK_OUTPUT_BYTES} bytes`,
          );
        }
        text += event.text;
      }
      return text;
    };

    const abandoned = new Promise<never>((_, reject) => {
      if (signal === undefined) return;
      if (signal.aborted) {
        reject(cancelled(signal));
        return;
      }
      signal.addEventListener("abort", () => reject(cancelled(signal)), { once: true });
    });

    return await Promise.race([read(), deadline, abandoned]);
  }

  async shutdown(): Promise<void> {
    this.stopped = true;
    this.freed();
    await Promise.allSettled([...this.starting]);
    const running = [...this.live];
    this.live.clear();
    await Promise.allSettled(running.map((session) => session.dispose()));
  }
}
