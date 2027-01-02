import { foldRuns } from "./webcheck.modules.js";

export type BuiltRows = Parameters<typeof foldRuns>[0];
export const drawn = (rows: BuiltRows): string[] =>
  rows.flatMap((row) => (row.kind === "group" ? row.children.map((child) => child.key) : [row.key]));
