import { mkdirSync } from "node:fs";
import type { AgentId } from "../acp/agents.js";
import { BOARD_AGENT_NICKNAME } from "../nickname.js";
import type { ManagedSession, SessionRegistry } from "../registry.js";

export const BOARD_AGENT_TITLE = "Board config";

export interface BoardAgentSpec {
  agent: AgentId;
  customAgent: string | null;
}

export class BoardAgents {
  private readonly registry: SessionRegistry;
  private readonly root: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: { registry: SessionRegistry; root: string }) {
    this.registry = options.registry;
    this.root = options.root;
  }

  current(): ManagedSession | null {
    let newest: ManagedSession | null = null;
    for (const one of this.registry.list()) {
      if (one.purpose === "board" && (newest === null || one.createdAt > newest.createdAt)) newest = one;
    }
    return newest;
  }

  async settle(): Promise<void> {
    const kept = this.current();
    for (const one of this.registry.list()) {
      if (one.purpose === "board" && one !== kept) await this.registry.retireBoardAgent(one);
    }
  }

  start(spec: BoardAgentSpec, replace: boolean): Promise<{ session: ManagedSession; created: boolean }> {
    const run = this.queue.then(() => this.startNow(spec, replace));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async startNow(spec: BoardAgentSpec, replace: boolean): Promise<{ session: ManagedSession; created: boolean }> {
    const held = this.current();
    if (held !== null && !replace) return { session: held, created: false };
    if (held !== null) await this.registry.retireBoardAgent(held);
    try {
      mkdirSync(this.root, { recursive: true, mode: 0o700 });
      const made = await this.registry.create({
        agent: spec.agent,
        customAgent: spec.customAgent,
        cwd: this.root,
        worktree: "never",
        nickname: BOARD_AGENT_NICKNAME,
        purpose: "board",
      });
      this.registry.setMeta(made, { title: BOARD_AGENT_TITLE });
      return { session: made, created: true };
    } catch (error) {
      if (held !== null) this.registry.reinstateBoardAgent(held);
      throw error;
    }
  }

  retire(): Promise<boolean> {
    const run = this.queue.then(async () => {
      const held = this.current();
      if (held === null) return false;
      await this.registry.retireBoardAgent(held);
      return true;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}
