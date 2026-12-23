// What a command run refuses before anything starts, written once for the app and the daemon (Q1.664).

/** The longest command a run takes, in UTF-8 bytes. */
export const MAX_RUN_COMMAND_BYTES = 16 * 1024;

export type CommandRefusal = "empty" | "too_long" | "control" | "bidi" | "invisible";

const BIDI = new Set([0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]);

const INVISIBLE = new Set([0x00ad, 0x115f, 0x1160, 0x180e, 0x200b, 0x200c, 0x200d, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0x3164, 0xfeff, 0xffa0]);

/** Why a command may not run as drawn: a character that would not show on the card is a different command from the one read. */
export function commandRefusal(command: string): CommandRefusal | null {
  if (command.trim() === "") return "empty";
  if (new TextEncoder().encode(command).length > MAX_RUN_COMMAND_BYTES) return "too_long";
  let found: CommandRefusal | null = null;
  for (const char of command) {
    const code = char.codePointAt(0)!;
    if ((code < 0x20 && code !== 0x0a && code !== 0x09) || (code >= 0x7f && code <= 0x9f)) return "control";
    if (BIDI.has(code)) found ??= "bidi";
    else if (INVISIBLE.has(code) || (code >= 0xe0000 && code <= 0xe007f)) found ??= "invisible";
  }
  return found;
}

/** The prompts a block may carry in front of a command: a terminal's `$`, and `!`, which Claude Code's box runs. */
export const COMMAND_PROMPTS = ["$ ", "! "] as const;

/** A block whose every non-blank line opens with the same prompt runs without it; anything else runs as written. */
export function withoutPrompt(text: string): string {
  const lines = text.split("\n");
  const written = lines.filter((line) => line.trim() !== "");
  if (written.length === 0) return text;
  const prompt = COMMAND_PROMPTS.find((candidate) => written.every((line) => line.trimStart().startsWith(candidate)));
  if (prompt === undefined) return text;
  return lines
    .map((line) => {
      if (line.trim() === "") return line;
      const indent = line.length - line.trimStart().length;
      return line.slice(0, indent) + line.slice(indent + prompt.length);
    })
    .join("\n");
}

/** `withoutPrompt`'s inverse for one prompt, flush-left: what the message must hold for a stripped command to be the agent's. */
export function withPrompt(flushLeftCommand: string, prompt: (typeof COMMAND_PROMPTS)[number]): string {
  return flushLeftCommand
    .split("\n")
    .map((line) => (line.trim() === "" ? line : `${prompt}${line}`))
    .join("\n");
}
