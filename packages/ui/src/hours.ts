const two = (value: number): string => String(value).padStart(2, "0");

export const HALVES = ["AM", "PM"] as const;

let read: () => boolean = () => true;

export function followHours(next: () => boolean): void {
  read = next;
}

export const hours24 = (): boolean => read();

export function clockText(hour: number, minute: number, second?: number): string {
  const rest = second === undefined ? two(minute) : `${two(minute)}:${two(second)}`;
  return hours24() ? `${two(hour)}:${rest}` : `${hour % 12 || 12}:${rest}\u00a0${HALVES[hour < 12 ? 0 : 1]}`;
}

export function readTime(typed: string): { hour: number; minute: number | null } | null {
  const found = /^(\d{1,4})(?::(\d{0,2}))?\s*(?:([ap])\.?m?\.?)?$/i.exec(typed.trim());
  if (found === null) return null;
  const [, lead = "", after, half] = found;
  const cut = lead.length <= 2 ? lead.length : lead.length === 4 || (half === undefined && Number(lead.slice(0, 2)) <= 23) ? 2 : 1;
  const tail = after ?? lead.slice(cut);
  if (after !== undefined && lead.length > 2) return null;
  let hour = Number(lead.slice(0, cut));
  const minute = after === undefined && tail === "" ? null : Number(tail.padEnd(2, "0"));
  if (half !== undefined) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half.toLowerCase() === "p" ? 12 : 0);
  }
  return hour > 23 || (minute ?? 0) > 59 ? null : { hour, minute };
}
