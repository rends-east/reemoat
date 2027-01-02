const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
] as const;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export interface Ymd {
  year: number;
  month: number;
  date: number;
}

function atMs(year: number, month: number, date: number): number {
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, date);
  return at.getTime();
}

function dayOf(ms: number): string {
  const at = new Date(ms);
  const pad = (n: number, width: number): string => String(n).padStart(width, "0");
  return `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1, 2)}-${pad(at.getUTCDate(), 2)}`;
}

export function parseDay(day: string): Ymd | null {
  const hit = DAY.exec(day);
  if (hit === null) return null;
  const year = Number(hit[1]);
  const month = Number(hit[2]);
  const date = Number(hit[3]);
  const at = new Date(atMs(year, month, date));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === date ? { year, month, date } : null;
}

export const isDay = (day: string): boolean => parseDay(day) !== null;

function msOf(day: string): number {
  const parsed = parseDay(day);
  return parsed === null ? Number.NaN : atMs(parsed.year, parsed.month, parsed.date);
}

export const daysInMonth = (year: number, month: number): number => new Date(atMs(year, month + 1, 0)).getUTCDate();

export const addDays = (day: string, count: number): string => dayOf(msOf(day) + count * MS);

export function addMonths(day: string, count: number): string {
  const parsed = parseDay(day);
  if (parsed === null) return day;
  const index = parsed.year * 12 + (parsed.month - 1) + count;
  const year = Math.floor(index / 12);
  const month = (index % 12 + 12) % 12 + 1;
  return dayOf(atMs(year, month, Math.min(parsed.date, daysInMonth(year, month))));
}

export const weekday = (day: string): number => (new Date(msOf(day)).getUTCDay() + 6) % 7;

export const weekStart = (day: string): string => addDays(day, -weekday(day));

export const weekEnd = (day: string): string => addDays(day, 6 - weekday(day));

export const nextWeek = (today: string): string => addDays(today, 7 - weekday(today));

export function monthGrid(day: string): string[] {
  const parsed = parseDay(day);
  if (parsed === null) return [];
  const first = weekStart(dayOf(atMs(parsed.year, parsed.month, 1)));
  return Array.from({ length: 42 }, (_, at) => addDays(first, at));
}

let zoneRead: () => string | undefined = () => undefined;

export function followZone(read: () => string | undefined): void {
  zoneRead = read;
}

export function todayOf(now: Date): string {
  const zone = zoneRead();
  if (zone !== undefined) return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return dayOf(atMs(now.getFullYear(), now.getMonth() + 1, now.getDate()));
}

export function dayText(day: string, today: string): string {
  const parsed = parseDay(day);
  if (parsed === null) return "";
  const now = parseDay(today);
  const words = `${MONTHS[parsed.month - 1]} ${parsed.date}`;
  return now !== null && now.year === parsed.year ? words : `${words}, ${parsed.year}`;
}

export type SpanSide = "start" | "due";

export interface Span {
  start: string | null;
  due: string | null;
}

export function spanChange(span: Span, side: SpanSide, day: string | null): Partial<Span> {
  if (side === "start") return day !== null && span.due !== null && day > span.due ? { start: day, due: day } : { start: day };
  return day !== null && span.start !== null && day < span.start ? { start: day, due: day } : { due: day };
}

export function spanWords(span: Span, today: string): string {
  if (span.start !== null && span.due !== null) return `${dayText(span.start, today)} – ${dayText(span.due, today)}`;
  if (span.start !== null) return `From ${dayText(span.start, today)}`;
  return span.due === null ? "" : `Due ${dayText(span.due, today)}`;
}

export function monthTitle(day: string): string {
  const parsed = parseDay(day);
  return parsed === null ? "" : `${MONTH_NAMES[parsed.month - 1]} ${parsed.year}`;
}

export function dayLabel(day: string): string {
  const parsed = parseDay(day);
  return parsed === null ? "" : `${WEEKDAYS[weekday(day)]}, ${MONTH_NAMES[parsed.month - 1]} ${parsed.date}, ${parsed.year}`;
}

export function firstWeekday(): number {
  try {
    const locale = new Intl.Locale(typeof navigator === "undefined" ? "en-GB" : navigator.language) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    return info === undefined ? 0 : (info.firstDay + 6) % 7;
  } catch {
    return 0;
  }
}

export const weekStartFrom = (day: string, first: number): string => addDays(day, -((weekday(day) - first + 7) % 7));

export const weekEndFrom = (day: string, first: number): string => addDays(weekStartFrom(day, first), 6);

export function monthGridFrom(day: string, first: number): string[] {
  const parsed = parseDay(day);
  if (parsed === null) return [];
  const start = weekStartFrom(dayOf(atMs(parsed.year, parsed.month, 1)), first);
  return Array.from({ length: 42 }, (_, at) => addDays(start, at));
}

export const weekdayNames = (first: number): string[] => Array.from({ length: 7 }, (_, at) => (WEEKDAYS[(first + at) % 7] ?? "").slice(0, 3));

export const monthShort = (month: number): string => MONTHS[month - 1] ?? "";

export function dayShort(day: string, today: string): string {
  const parsed = parseDay(day);
  if (parsed === null) return "";
  const now = parseDay(today);
  const words = `${(WEEKDAYS[weekday(day)] ?? "").slice(0, 3)}, ${MONTHS[parsed.month - 1]} ${parsed.date}`;
  return now !== null && now.year === parsed.year ? words : `${words}, ${parsed.year}`;
}

export const addYears = (day: string, count: number): string => addMonths(day, count * 12);
