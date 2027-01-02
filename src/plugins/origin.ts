export class PluginOrigins {
  private readonly turns = new Map<string, string>();

  claimTurn(sessionId: string, pluginId: string): () => void {
    const prior = this.turns.get(sessionId);
    this.turns.set(sessionId, pluginId);
    return () => {
      if (prior === undefined) this.turns.delete(sessionId);
      else this.turns.set(sessionId, prior);
    };
  }

  takeTurn(sessionId: string): string | null {
    const held = this.turns.get(sessionId);
    if (held === undefined) return null;
    this.turns.delete(sessionId);
    return held;
  }

  forget(sessionId: string): void {
    this.turns.delete(sessionId);
  }

  get held(): number {
    return this.turns.size;
  }
}
