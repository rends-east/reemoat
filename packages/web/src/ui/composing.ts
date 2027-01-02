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
