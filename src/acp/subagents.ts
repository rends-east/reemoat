export interface ToolCallLineage {
  parentToolCallId: string | null;
  subagent: boolean;
}

const NO_LINEAGE: ToolCallLineage = { parentToolCallId: null, subagent: false };

export const MAX_PARENT_ID_CHARS = 256;

export function toolCallLineage(update: {
  toolCallId: string;
  _meta?: unknown;
}): ToolCallLineage {
  const meta = update._meta;
  if (typeof meta !== "object" || meta === null) return NO_LINEAGE;
  const claudeCode = (meta as { claudeCode?: unknown }).claudeCode;
  if (typeof claudeCode !== "object" || claudeCode === null) return NO_LINEAGE;

  const raw = (claudeCode as { parentToolUseId?: unknown }).parentToolUseId;
  const parent =
    typeof raw === "string" && raw.length > 0 && raw.length <= MAX_PARENT_ID_CHARS ? raw : null;

  return {
    parentToolCallId: parent === update.toolCallId ? null : parent,
    subagent: (claudeCode as { subagent?: unknown }).subagent === true,
  };
}

export function claudeToolName(update: { _meta?: unknown }): string | null {
  const name = claudeCodeMeta(update)?.["toolName"];
  return typeof name === "string" ? name : null;
}

export function launchedInBackground(update: { _meta?: unknown }): boolean {
  const response = claudeCodeMeta(update)?.["toolResponse"];
  return typeof response === "object" && response !== null && (response as { status?: unknown }).status === "async_launched";
}

const SUBAGENT_HANDBACK = "SubagentHandback";

export function endsDelegation(update: { _meta?: unknown }, lineage: ToolCallLineage): boolean {
  return lineage.parentToolCallId !== null && claudeToolName(update) === SUBAGENT_HANDBACK;
}

function claudeCodeMeta(update: { _meta?: unknown }): Record<string, unknown> | null {
  const meta = update._meta;
  if (typeof meta !== "object" || meta === null) return null;
  const claudeCode = (meta as { claudeCode?: unknown }).claudeCode;
  return typeof claudeCode === "object" && claudeCode !== null ? (claudeCode as Record<string, unknown>) : null;
}
