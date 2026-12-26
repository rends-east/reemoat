import { waitsAcceptance } from "../skills/model.js";
import type { LinkState } from "../skills/types.js";

/** The tab an agent's approval in the inbox leads to: skills, unless only tools wait. */
export function waitingTab(skills: readonly { state: LinkState }[], tools: readonly { state: LinkState }[]): "skills" | "tools" {
  return !skills.some(waitsAcceptance) && tools.some(waitsAcceptance) ? "tools" : "skills";
}
