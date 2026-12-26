/** Who may start an agent (AGT-017): its machine's owner, and whom the access list admits. */

export interface AccessTarget {
  type: "workspace" | "member";
  id?: string;
}

export type Access = { mode: "private" } | { mode: "public_to"; targets: AccessTarget[] };

/** Says nothing of membership or of a guest, which the caller has asked already. */
export function admits(agent: { ownerId: string; mode: string; targets: AccessTarget[] }, userId: string): boolean {
  if (agent.ownerId === userId) return true;
  if (agent.mode !== "public_to") return false;
  // An empty list admits everyone (AGT-019).
  return agent.targets.length === 0 || agent.targets.some((one) => one.type === "workspace" || one.id === userId);
}
