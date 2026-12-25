/** A code has linked its machine once that is online after having been away: an old link says nothing about the new code. */
export function linkStep(away: boolean, online: boolean): { away: boolean; linked: boolean } {
  return { away: away || !online, linked: away && online };
}

export function removalWords(agents: readonly { name: string }[]): string {
  if (agents.length === 0) return "No agent of this workspace lives on it.";
  const names = agents.map((one) => one.name).join(", ");
  return agents.length === 1 ? `This agent of this workspace lives on it: ${names}. It will not be able to run.` : `These agents of this workspace live on it: ${names}. They will not be able to run.`;
}

/** What identity has removed or renamed that the team server still holds as before. */
export function unsaid(
  team: readonly { id: string; name: string; mine: boolean }[],
  own: readonly { id: string; name: string; hidden?: boolean }[],
): { forget: string[]; rename: { id: string; name: string }[] } {
  const forget: string[] = [];
  const rename: { id: string; name: string }[] = [];
  for (const one of team) {
    if (!one.mine) continue;
    const held = own.find((each) => each.id === one.id);
    if (held === undefined) forget.push(one.id);
    else if (held.hidden !== true && held.name !== one.name) rename.push({ id: one.id, name: held.name });
  }
  return { forget, rename };
}
