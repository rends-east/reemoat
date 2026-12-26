import { argSecrets, SECRET_MASK, type TeamRunSettings } from "@reemoat/protocol";

/** An agent's env values and secret arguments, taken out of whatever its run says before that goes anywhere. */

const MIN_CHARS = 8;

export class Mask {
  private constructor(private readonly secrets: readonly string[]) {}

  /** Null where there is nothing long enough to hide. */
  static of(settings: TeamRunSettings | null | undefined, more: readonly string[] = []): Mask | null {
    const own = settings === null || settings === undefined ? [] : [...Object.values(settings.env), ...argSecrets(settings.args)];
    const values = [...own, ...more].filter((value) => value.length >= MIN_CHARS);
    // As written inside a JSON string too: a printed environment is one.
    const all = [...new Set(values.flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]))];
    return all.length === 0 ? null : new Mask(all.sort((a, b) => b.length - a.length));
  }

  text(text: string): string {
    return this.secrets.reduce((out, secret) => out.replaceAll(secret, SECRET_MASK), text);
  }

  value<T>(value: T, depth = 0): T {
    if (typeof value === "string") return this.text(value) as T;
    if (typeof value !== "object" || value === null || depth > 32) return value;
    if (Array.isArray(value)) return value.map((one: unknown) => this.value(one, depth + 1)) as T;
    return Object.fromEntries(Object.entries(value).map(([key, one]) => [this.text(key), this.value(one, depth + 1)])) as T;
  }

  /** How much of the end of `text` may be the beginning of a secret still being said. */
  unfinished(text: string): number {
    let longest = 0;
    for (const secret of this.secrets) {
      for (let length = Math.min(secret.length - 1, text.length); length > longest; length -= 1) {
        if (secret.startsWith(text.slice(-length))) longest = length;
      }
    }
    return longest;
  }
}
