import { TEAM_RUN_TEXT_MAX_CHARS } from "@reemoat/protocol";

import type { SessionEvent } from "../events.js";
import type { Mask } from "../mask.js";

const MAX_STRING_CHARS = 16 * 1024;
const MAX_ITEMS = 200;
const MAX_DATA_BYTES = 256 * 1024;

const KINDS: ReadonlySet<SessionEvent["type"]> = new Set([
  "text",
  "tool_call",
  "tool_call_update",
  "file_change",
  "plan",
  "permission_request",
  "permission_resolved",
  "elicitation_request",
  "elicitation_resolved",
  "file_sent",
  "error",
  "turn_end",
]);

/** A NUL or half a surrogate pair is refused by the server's database, and a refused write is sent again for ever. */
export function storable(text: string): string {
  return text.replaceAll("\u0000", "").replace(/\p{Surrogate}/gu, "\uFFFD");
}

function clip(value: unknown, depth: number): unknown {
  if (typeof value === "string") return storable(value.slice(0, MAX_STRING_CHARS));
  if (typeof value !== "object" || value === null) return value;
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((one) => clip(one, depth + 1));
  return Object.fromEntries(Object.entries(value).slice(0, MAX_ITEMS).map(([key, one]) => [storable(key), clip(one, depth + 1)]));
}

/** Null for what a run's reader has no use for. */
export function runEvent(event: SessionEvent): { kind: string; data: unknown } | null {
  if (!KINDS.has(event.type) || (event.type === "text" && event.role !== "agent")) return null;
  // What a turn used travels in the finish alone.
  const { type, ...rest } = event.type === "turn_end" ? { type: event.type, stopReason: event.stopReason, usage: event.usage } : event;
  const data = clip(rest, 0);
  return { kind: type, data: Buffer.byteLength(JSON.stringify(data)) > MAX_DATA_BYTES ? { truncated: true } : data };
}

type Text = Extract<SessionEvent, { type: "text" }>;

/** A secret may arrive split over two chunks, so a chunk's end that could begin one waits for the next. */
export class Outgoing {
  private held: Text | null = null;

  constructor(private readonly mask: Mask | null) {}

  pass(event: SessionEvent): SessionEvent[] {
    const mask = this.mask;
    if (mask === null) return [event];
    // What is not passed on does not come between two chunks.
    if (runEvent(event) === null) return [];
    if (event.type !== "text") return [...this.flush(), mask.value(event)];
    const goesOn = this.held !== null && this.held.thought === event.thought && this.held.messageId === event.messageId;
    const before = goesOn ? [] : this.flush();
    const text = mask.known((goesOn ? this.held!.text : "") + event.text);
    const cut = text.length - mask.unfinished(text);
    this.held = cut < text.length ? { ...event, text: text.slice(cut) } : null;
    return cut > 0 ? [...before, { ...event, text: mask.text(text.slice(0, cut)) }] : before;
  }

  private flush(): SessionEvent[] {
    const held = this.held;
    this.held = null;
    return held === null ? [] : [{ ...held, text: this.mask!.text(held.text) }];
  }
}

/** The agent's words of one turn, its thinking left out. */
export class Said {
  private text = "";
  private messageId: string | null = null;
  private before = "";

  constructor(
    private readonly mask: Mask | null = null,
    private readonly whole = false,
  ) {}

  private shown(text: string): string {
    return this.mask === null ? text : this.mask.text(text);
  }

  add(event: SessionEvent): void {
    if (!this.whole && event.type === "tool_call" && event.parentToolCallId === null) {
      if (this.text.trim() !== "") this.before = this.text;
      this.text = "";
      this.messageId = null;
      return;
    }
    if (event.type !== "text" || event.role !== "agent" || event.thought) return;
    const another = this.messageId !== null && event.messageId !== null && event.messageId !== this.messageId;
    if (another && this.text.length > 0 && !this.text.endsWith("\n")) this.text += "\n\n";
    this.messageId = event.messageId;
    this.text += event.text;
    if (this.text.length > 2 * TEAM_RUN_TEXT_MAX_CHARS) this.text = this.shown(this.text).slice(-TEAM_RUN_TEXT_MAX_CHARS);
  }

  /** The end is kept where it is too long: the answer is there. */
  get final(): string {
    const last = this.text.trim() === "" && this.before !== "" ? this.before : this.text;
    return storable(this.shown(last).slice(-TEAM_RUN_TEXT_MAX_CHARS));
  }
}
