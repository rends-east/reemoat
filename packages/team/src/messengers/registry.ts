import { telegram } from "./telegram.js";
import type { Adapter } from "./types.js";

export const ADAPTERS = new Map<string, Adapter>([telegram].map((one) => [one.kind, one]));
