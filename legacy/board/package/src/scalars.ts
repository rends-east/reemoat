import { isScalar } from "yaml";

export function stringOf(node: unknown): string | null {
  return isScalar(node) && typeof node.value === "string" ? node.value : null;
}
