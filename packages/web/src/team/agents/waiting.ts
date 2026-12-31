import { waitsAcceptance } from "../skills/model.js";
import type { LinkState } from "../skills/types.js";

export function waitingTab(skills: readonly { state: LinkState }[], tools: readonly { state: LinkState }[]): "skills" | "tools" {
  return !skills.some(waitsAcceptance) && tools.some(waitsAcceptance) ? "tools" : "skills";
}
