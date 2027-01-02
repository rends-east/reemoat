export interface ScriptHolder {
  kind: "update" | "install";
  agent: string | null;
  since: number;
}

export class AgentScriptGate {
  private held: ScriptHolder | null = null;

  tryHold(kind: "update" | "install", agent: string | null = null, now = Date.now()): boolean {
    if (this.held !== null) return false;
    this.held = { kind, agent, since: now };
    return true;
  }

  release(kind: "update" | "install"): void {
    if (this.held?.kind === kind) this.held = null;
  }

  get holder(): ScriptHolder | null {
    return this.held;
  }
}
