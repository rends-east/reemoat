export function composerPlaceholder(state: {
  blocked: boolean;
  reconnecting: boolean;
  working: boolean;
  revising: boolean;
  hasCommands: boolean;
}): string {
  if (state.revising) return "Say what to change…";
  if (state.blocked) return "Answer the request above first";
  if (state.reconnecting) return "Reconnecting the agent…";
  if (state.working) return "Agent is working…";
  return state.hasCommands ? "Type / for commands" : "Message…";
}

export const VERBATIM_FIELD = { spellCheck: false, autoCorrect: "off" } as const;

export function sentText(text: string): string {
  return text.replace(/^\s*\n/, "").trimEnd();
}

export function focusWorthKeeping(active: unknown): boolean {
  if (active === null || typeof active !== "object") return false;
  const element = active as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
  };
  if (element.isContentEditable === true) return true;
  const tag = (element.tagName ?? "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return element.getAttribute?.("aria-expanded") === "true";
}

export function shouldFocusComposer(state: {
  hasBox: boolean;
  pointerCoarse: boolean;
  focusHeldElsewhere: boolean;
  blocked: boolean;
  fromKeyboardNav: boolean;
}): boolean {
  return (
    state.hasBox &&
    !state.pointerCoarse &&
    !state.focusHeldElsewhere &&
    !state.blocked &&
    !state.fromKeyboardNav
  );
}

export function shouldReleaseComposer(state: {
  blocked: boolean;
  focused: boolean;
  draftEmpty: boolean;
}): boolean {
  return state.blocked && state.focused && state.draftEmpty;
}

let keyNav = false;

export function markKeyNav(): void {
  keyNav = true;
}

export function takeKeyNav(): boolean {
  const was = keyNav;
  keyNav = false;
  return was;
}
