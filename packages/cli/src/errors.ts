export class ReemoatError extends Error {
  private constructor(
    /** Who said no: the server's own answer, or this client before or after it. */
    readonly where: "server" | "client",
    readonly status: number,
    readonly code: string,
    message: string,
    readonly detail: unknown,
    readonly remedy: string | null,
  ) {
    super(message);
    this.name = "ReemoatError";
  }

  static client(code: string, message: string, detail: unknown = null, remedy: string | null = null): ReemoatError {
    return new ReemoatError("client", 0, code, message, detail, remedy);
  }

  /** The error envelope the server answers in, or the status alone. */
  static server(status: number, body: unknown): ReemoatError {
    const error = (body as { error?: { code?: unknown; message?: unknown; detail?: unknown } } | null)?.error;
    const code = typeof error?.code === "string" ? error.code : `http_${status}`;
    const message = typeof error?.message === "string" ? error.message : `the server answered ${status}`;
    return new ReemoatError("server", status, code, message, error?.detail ?? null, REMEDIES[code] ?? null);
  }

  toJSON(): Record<string, unknown> {
    return { error: { where: this.where, status: this.status, code: this.code, message: this.message, detail: this.detail, remedy: this.remedy } };
  }
}

const REMEDIES: Record<string, string> = {
  invalid_api_key: "check REEMOAT_API_KEY; a key is shown once, when it is made",
  api_key_revoked: "make a new key in the Reemoat app's settings",
  password_change_required: "sign in to the Reemoat app and set a new password first",
};

/** Whether the server was not there to answer, rather than answered no. */
export function isUnreachable(error: unknown): boolean {
  if (!(error instanceof ReemoatError)) return false;
  if (error.where === "client") return error.code === "unreachable" || error.code === "timeout";
  return error.status === 502 || error.status === 504 || (error.status === 503 && (error.code === "identity_unreachable" || error.code === "http_503"));
}
