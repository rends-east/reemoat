export const HARD_MACHINE_CEILING = 50;

export const MACHINE_LIMIT_KEY = "machines.per_user";

export function machineLimitChangeNotice(name: string, owned: number, next: number): string | null {
  const stopping = owned - next;
  if (stopping <= 0) return null;
  return (
    `${name} has ${owned}. Limit ${next} stops the newest ` +
    `${stopping === 1 ? "one" : String(stopping)} working; raising brings ` +
    `${stopping === 1 ? "it" : "them"} back.`
  );
}

export function fleetMachineLimitNotice(current: string, next: string): string | null {
  const resolve = (raw: string): number => {
    const text = raw.trim();
    if (text.length === 0) return HARD_MACHINE_CEILING;
    return /^\d+$/.test(text) ? Number.parseInt(text, 10) : HARD_MACHINE_CEILING;
  };
  const from = resolve(current);
  const to = resolve(next);
  if (to >= from) return null;
  return to === 0
    ? "Every machine on the server stops. Raising the limit brings them back."
    : `Default drops to ${to}; machines over it stop. Raising the limit brings them back.`;
}

export function machineLimitProblem(draft: string): string | null {
  const text = draft.trim();
  if (text.length === 0) return null;
  if (!/^\d+$/.test(text)) return "Whole number, or empty for the default.";
  if (Number.parseInt(text, 10) > HARD_MACHINE_CEILING) {
    return `${HARD_MACHINE_CEILING} machines per person is the fleet-wide ceiling.`;
  }
  return null;
}
