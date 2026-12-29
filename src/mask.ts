import { argSecrets, SECRET_MASK, type TeamRunSettings } from "@reemoat/protocol";

/** An agent's env values and secret arguments, taken out of whatever its run says before that goes anywhere. */

const MIN_CHARS = 8;
/** A GitHub App's key by its shape, and the end of one still being said. */
const KEY = /ghs_[A-Za-z0-9_-]{16,}(?:\.[A-Za-z0-9_-]+)*/g;
const HALF_KEY = /(?:ghs_[A-Za-z0-9_.-]*|(?<![A-Za-z0-9_])(?:ghs|gh|g))$/;

/** As written inside a JSON string too: a printed environment is one. */
const forms = (values: readonly string[]): string[] =>
  values.filter((value) => value.length >= MIN_CHARS).flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]);

export class Mask {
  private constructor(
    private secrets: readonly string[],
    private readonly shaped: boolean,
  ) {}

  /** Null where there is nothing long enough to hide. */
  static of(settings: TeamRunSettings | null | undefined, more: readonly string[] = []): Mask | null {
    const mask = Mask.made(settings, more, false);
    return mask.secrets.length === 0 ? null : mask;
  }

  /** For a run given keys as it goes: there before the first one is, and hides any key by its shape. */
  static keyed(settings: TeamRunSettings | null | undefined, more: readonly string[] = []): Mask {
    return Mask.made(settings, more, true);
  }

  private static made(settings: TeamRunSettings | null | undefined, more: readonly string[], shaped: boolean): Mask {
    const own = settings === null || settings === undefined ? [] : [...Object.values(settings.env), ...argSecrets(settings.args)];
    const mask = new Mask([], shaped);
    mask.add(...own, ...more);
    return mask;
  }

  add(...values: string[]): void {
    // Longest first, or a secret inside another leaves the rest of it.
    this.secrets = [...new Set([...this.secrets, ...forms(values)])].sort((a, b) => b.length - a.length);
  }

  /** Only what is known by its value: what may still grow is left for `unfinished`. */
  known(text: string): string {
    return this.secrets.reduce((out, secret) => out.replaceAll(secret, SECRET_MASK), text);
  }

  text(text: string): string {
    return this.shaped ? this.known(text).replace(KEY, SECRET_MASK) : this.known(text);
  }

  value<T>(value: T, depth = 0): T {
    if (typeof value === "string") return this.text(value) as T;
    if (typeof value !== "object" || value === null || depth > 32) return value;
    if (Array.isArray(value)) return value.map((one: unknown) => this.value(one, depth + 1)) as T;
    return Object.fromEntries(Object.entries(value).map(([key, one]) => [this.text(key), this.value(one, depth + 1)])) as T;
  }

  /** How much of the end of `text` may be the beginning of a secret still being said. */
  unfinished(text: string): number {
    let longest = this.shaped ? (HALF_KEY.exec(text)?.[0].length ?? 0) : 0;
    for (const secret of this.secrets) {
      for (let length = Math.min(secret.length - 1, text.length); length > longest; length -= 1) {
        if (secret.startsWith(text.slice(-length))) longest = length;
      }
    }
    return longest;
  }
}
