export interface AccessTarget {
  type: "workspace" | "member";
  id?: string;
}

export type Access = { mode: "private" } | { mode: "public_to"; targets: AccessTarget[] };

export function admits(agent: { ownerId: string; mode: string; targets: AccessTarget[] }, userId: string): boolean {
  if (agent.ownerId === userId) return true;
  if (agent.mode !== "public_to") return false;
  return agent.targets.length === 0 || agent.targets.some((one) => one.type === "workspace" || one.id === userId);
}
