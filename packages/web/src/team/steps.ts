import { buildTail, permissionDecisions, type TailNode } from "../ui/tail";
import type { SessionEvent, StoredEvent } from "../wire";
import type { RunEvent } from "./types";

const str = (value: unknown, otherwise: string): string => (typeof value === "string" ? value : otherwise);
const orNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

const TOOL_WORDS: Record<string, string> = { team_react: "React with an emoji", team_ask: "Ask with choices", team_ask_close: "Close a question" };

/** The tools of our own servers that are not `team_`; a name here counts only behind the server's, as another's tool may share it. */
const OWN_WORDS: Record<string, string> = {
  list_agents: "List agents", send_message: "Send a message", send_file: "Send a file", ask_question: "Ask a question",
  list_tasks: "List tasks", task_update: "Update a task", propose_tasks: "Propose tasks", list_projects: "List projects",
  board_guide: "Read the board guide", board_get: "Read the board", board_check: "Check the board", board_simulate: "Try out the board",
  board_propose: "Propose a board change", board_apply: "Apply the board",
};

// claude `mcp__reemoat__x`, codex `mcp.reemoat.x`, cursor `reemoat: x`, grok `reemoat__x`, opencode `reemoat_x`.
const OWN_TOOL = /^(?:Tool: )?((?:mcp__|mcp\.)?reemoat(?:__|_|\.|\/|: ?))?([a-z]+(?:_[a-z]+)+)$/;

/** A tool of our own, however the agent spells its server, in words; any other title as it is. */
export function toolTitle(title: string, done = false): string {
  const [, server, name] = OWN_TOOL.exec(title.trim()) ?? [];
  if (name === undefined) return title;
  if (name === "agent_draft") return done ? "Filled in the draft" : "Filling in the draft";
  if (name.startsWith("team_")) {
    const said = name.slice(5).replaceAll("_", " ");
    return TOOL_WORDS[name] ?? `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
  }
  return (server === undefined ? undefined : OWN_WORDS[name]) ?? title;
}

/** The session event a run event carries, with what a clipped one lost filled in; null where there is nothing to draw. */
function sessionEvent(kind: string, data: unknown): SessionEvent | null {
  const d = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  const whole = { ...d, type: kind } as Record<string, unknown>;
  switch (kind) {
    case "text":
      if (typeof d["text"] !== "string") return null;
      return { ...whole, role: "agent", thought: d["thought"] === true, messageId: orNull(d["messageId"]) } as unknown as SessionEvent;
    case "tool_call":
    case "tool_call_update": {
      if (typeof d["toolCallId"] !== "string") return null;
      const call = kind === "tool_call";
      return {
        ...whole,
        title: call ? str(d["title"], d["toolCallId"]) : orNull(d["title"]),
        kind: str(d["kind"], "other"),
        status: call ? str(d["status"], "pending") : orNull(d["status"]),
        locations: list(d["locations"]),
        rawInput: d["rawInput"] ?? null,
        content: Array.isArray(d["content"]) ? d["content"] : null,
        images: Array.isArray(d["images"]) ? d["images"] : null,
        parentToolCallId: orNull(d["parentToolCallId"]),
        subagent: d["subagent"] === true,
        backgrounded: d["backgrounded"] === true,
      } as unknown as SessionEvent;
    }
    case "file_change":
      if (typeof d["path"] !== "string" || typeof d["newText"] !== "string") return null;
      return { ...whole, oldText: orNull(d["oldText"]), toolCallId: orNull(d["toolCallId"]) } as unknown as SessionEvent;
    case "plan":
      return { ...whole, entries: list(d["entries"]) } as unknown as SessionEvent;
    case "permission_request":
      return { ...whole, options: list(d["options"]), title: str(d["title"], "permission"), toolCallId: orNull(d["toolCallId"]) } as unknown as SessionEvent;
    case "permission_resolved":
    case "elicitation_request":
    case "elicitation_resolved":
      return { ...whole, title: str(d["title"], "permission"), message: str(d["message"], "a question"), toolCallId: orNull(d["toolCallId"]) } as unknown as SessionEvent;
    case "file_sent":
      return typeof d["file"] === "object" && d["file"] !== null ? (whole as unknown as SessionEvent) : null;
    case "error":
      return { ...whole, message: str(d["message"], "the agent reported an error") } as unknown as SessionEvent;
    case "turn_end":
      return { ...whole, stopReason: str(d["stopReason"], "end_turn") } as unknown as SessionEvent;
    default:
      return null;
  }
}

export interface Folded {
  rows: TailNode[];
  /** The words after the last step of a finished run; empty while it works, or where it ended on a step. */
  answer: string;
  steps: number;
  /** Some of the agent's words are in `rows` or `answer`. */
  spoke: boolean;
}

/** A run's events as the transcript folds them: pieces joined, a call with its updates as one step, no row for a plain turn end. */
export function foldRun(events: readonly RunEvent[], finished: boolean): Folded {
  const stored: StoredEvent[] = [];
  for (const one of events) {
    const event = sessionEvent(one.kind, one.data);
    if (event !== null) stored.push({ seq: one.seq, ts: one.at, event });
  }
  const rows = buildTail(stored, [], 0, permissionDecisions(stored)).rows.filter((row) => row.kind !== "text" || row.text.trim() !== "");
  const spoke = rows.some((row) => row.kind === "text");
  const said: string[] = [];
  if (finished) {
    for (let last = rows.at(-1); last?.kind === "text"; last = rows.at(-1)) {
      said.unshift(last.text);
      rows.pop();
    }
  }
  const steps = new Set(stored.flatMap(({ event }) => (event.type === "tool_call" ? [event.toolCallId] : []))).size;
  return { rows, answer: said.join("\n\n"), steps, spoke };
}
