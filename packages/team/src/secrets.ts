import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/** Agents' env and arguments at rest: AES-256-GCM bound to workspace, agent and field; with no key, stored plain. */

const IV_BYTES = 12;
const TAG_BYTES = 16;

export class Unopenable extends Error {
  constructor() {
    super("a stored secret could not be opened");
  }
}

export type SecretField = "env" | "args" | "git_token" | "git_hook" | "server_env" | "server_url" | "server_headers" | "app_secret" | "app_account" | "app_signin" | "bot" | "trigger_secret" | "github_app";

export class Vault {
  private constructor(private readonly key: Buffer | null) {}

  get keyed(): boolean {
    return this.key !== null;
  }

  /** Throws for a key that is set and is not 32 bytes of base64. */
  static create(key: string | null | undefined): Vault {
    const text = (key ?? "").trim();
    if (text === "") return new Vault(null);
    const read = Buffer.from(text, "base64");
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(text) || read.length !== 32) throw new Error("REEMOAT_TEAM_SECRET_KEY must be 32 bytes in base64");
    return new Vault(read);
  }

  /** A signature under the secret key, for what is signed before there is any other secret. */
  sign(purpose: string, payload: string): string {
    if (this.key === null) throw new Unopenable();
    return createHmac("sha256", this.key).update(`reemoat-${purpose}\n${payload}`).digest("base64url");
  }

  seal(workspaceId: string, agentId: string, field: SecretField, value: unknown): string {
    const plain = JSON.stringify(value);
    if (this.key === null) return `p:${plain}`;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(`${workspaceId}\n${agentId}\n${field}`));
    const sealed = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return `s:${Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64")}`;
  }

  /** Nothing of what was read is in what it throws. */
  open(workspaceId: string, agentId: string, field: SecretField, stored: string): unknown {
    try {
      if (stored.startsWith("p:")) return JSON.parse(stored.slice(2));
      if (this.key === null || !stored.startsWith("s:")) throw new Unopenable();
      const bytes = Buffer.from(stored.slice(2), "base64");
      const decipher = createDecipheriv("aes-256-gcm", this.key, bytes.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(`${workspaceId}\n${agentId}\n${field}`));
      decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8"));
    } catch {
      // A parser's or a cipher's own words may quote what it was given.
      throw new Unopenable();
    }
  }

  /** Null where the stored value cannot be opened. */
  args(workspaceId: string, agentId: string, stored: string | null): string[] | null {
    return this.read(workspaceId, agentId, "args", stored, []) as string[] | null;
  }

  env(workspaceId: string, agentId: string, stored: string | null): Record<string, string> | null {
    return this.read(workspaceId, agentId, "env", stored, {}) as Record<string, string> | null;
  }

  private read(workspaceId: string, agentId: string, field: SecretField, stored: string | null, none: unknown): unknown {
    if (stored === null) return none;
    try {
      return this.open(workspaceId, agentId, field, stored);
    } catch {
      // Unopenable is all there is to know of it.
      return null;
    }
  }
}
