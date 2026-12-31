import type { Untranslatable } from "../translate/types.js";
import { shapeForChatgptPlan } from "./chatgpt.js";

export const SHAPES: Readonly<Record<string, (body: unknown) => { body: unknown } | Untranslatable>> = {
  "openai-siwc": shapeForChatgptPlan,
};
