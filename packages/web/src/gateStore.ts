import { signedOutText, type AuthFailure } from "./account";
import * as cp from "./cp";
import type { InstanceConfig } from "./instance";
import type { SignInAuth } from "./signInAuth";
import type { Me, SessionToken } from "./wire";

export interface GateState {
  phase: "signed_out" | "loading" | "ready";
  me: Me | null;
  config: InstanceConfig | null;
  authError: string | null;
}

class GateStore implements SignInAuth {
  private listeners = new Set<() => void>();
  private snapshot: GateState = {
    phase: cp.currentCredential() === null ? "signed_out" : "loading",
    me: null,
    config: null,
    authError: null,
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): GateState => this.snapshot;

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private patch(fields: Partial<GateState>): void {
    this.snapshot = { ...this.snapshot, ...fields };
    this.emit();
  }

  async refreshConfig(): Promise<void> {
    try {
      this.patch({ config: await cp.instanceConfig() });
    } catch {}
  }

  async refreshMe(): Promise<void> {
    try {
      this.patch({ me: await cp.me() });
    } catch {}
  }

  async login(name: string, password: string): Promise<void> {
    const me = await cp.login(name, password);
    this.patch({ me, authError: null });
    await this.settle();
  }

  async adoptSession(token: SessionToken): Promise<void> {
    cp.setSession(token.token);
    this.patch({ me: token.user, authError: null });
    await this.settle();
  }

  private async settle(): Promise<void> {
    this.patch({ phase: "loading" });
    try {
      this.patch({ me: await cp.me(), phase: "ready", authError: null });
    } catch {}
  }

  handleSignedOut(failure: AuthFailure): void {
    this.patch({ phase: "signed_out", me: null, authError: signedOutText(failure) });
  }

  async signOut(): Promise<void> {
    await cp.logout();
    window.location.href = "/";
  }
}

export const store = new GateStore();
