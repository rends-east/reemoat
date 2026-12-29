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

/** Null for anything that is not a real calendar day, so 2026-02-30 is refused rather than rolled over. */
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

/** The same date a month on, held to the end of a shorter month. */
export function addMonths(day: string, count: number): string {
  const parsed = parseDay(day);
  if (parsed === null) return day;
  const index = parsed.year * 12 + (parsed.month - 1) + count;
  const year = Math.floor(index / 12);
  const month = (index % 12 + 12) % 12 + 1;
  return dayOf(atMs(year, month, Math.min(parsed.date, daysInMonth(year, month))));
}

/** Monday is 0. */
export const weekday = (day: string): number => (new Date(msOf(day)).getUTCDay() + 6) % 7;

export const weekStart = (day: string): string => addDays(day, -weekday(day));

export const weekEnd = (day: string): string => addDays(day, 6 - weekday(day));

/** The Monday after `today`, which is what "next week" means on a calendar that starts its weeks there. */
export const nextWeek = (today: string): string => addDays(today, 7 - weekday(today));

/** Six whole weeks from the Monday on or before the month's first day, so the month never changes height. */
export function monthGrid(day: string): string[] {
  const parsed = parseDay(day);
  if (parsed === null) return [];
  const first = weekStart(dayOf(atMs(parsed.year, parsed.month, 1)));
  return Array.from({ length: 42 }, (_, at) => addDays(first, at));
}

let zoneRead: () => string | undefined = () => undefined;

/** The page says whose day "today" is: a person's chosen time zone rather than the machine's. */
export function followZone(read: () => string | undefined): void {
  zoneRead = read;
}

/** The person's own today: the calendar date in their zone, else the local one. */
export function todayOf(now: Date): string {
  const zone = zoneRead();
  if (zone !== undefined) return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return dayOf(atMs(now.getFullYear(), now.getMonth() + 1, now.getDate()));
}

/** "Dec 28", and "Dec 28, 2027" when it is another year than today's. */
export function dayText(day: string, today: string): string {
  const parsed = parseDay(day);
  if (parsed === null) return "";
  const now = parseDay(today);
  const words = `${MONTHS[parsed.month - 1]} ${parsed.date}`;
  return now !== null && now.year === parsed.year ? words : `${words}, ${parsed.year}`;
}

export function monthTitle(day: string): string {
  const parsed = parseDay(day);
  return parsed === null ? "" : `${MONTH_NAMES[parsed.month - 1]} ${parsed.year}`;
}

export function dayLabel(day: string): string {
  const parsed = parseDay(day);
  return parsed === null ? "" : `${WEEKDAYS[weekday(day)]}, ${MONTH_NAMES[parsed.month - 1]} ${parsed.date}, ${parsed.year}`;
}

/** The reader's own first day of the week as a Monday-based number (0 Monday … 6 Sunday), Monday where the platform does not say. */
export function firstWeekday(): number {
  try {
    const locale = new Intl.Locale(typeof navigator === "undefined" ? "en-GB" : navigator.language) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    return info === undefined ? 0 : (info.firstDay + 6) % 7;
  } catch {
    // A platform without Intl.Locale: Monday.
    return 0;
  }
}

/** The day a week starts on, counted from the reader's first weekday. */
export const weekStartFrom = (day: string, first: number): string => addDays(day, -((weekday(day) - first + 7) % 7));

export const weekEndFrom = (day: string, first: number): string => addDays(weekStartFrom(day, first), 6);

/** Six whole weeks from the first weekday on or before the month's first day. */
export function monthGridFrom(day: string, first: number): string[] {
  const parsed = parseDay(day);
  if (parsed === null) return [];
  const start = weekStartFrom(dayOf(atMs(parsed.year, parsed.month, 1)), first);
  return Array.from({ length: 42 }, (_, at) => addDays(start, at));
}

/** The three-letter names of the weekdays, from the first weekday. */
export const weekdayNames = (first: number): string[] => Array.from({ length: 7 }, (_, at) => (WEEKDAYS[(first + at) % 7] ?? "").slice(0, 3));

export const monthShort = (month: number): string => MONTHS[month - 1] ?? "";

/** "Mon, Dec 28", with the year when it is another one. */
export function dayShort(day: string, today: string): string {
  const parsed = parseDay(day);
  if (parsed === null) return "";
  const now = parseDay(today);
  const words = `${(WEEKDAYS[weekday(day)] ?? "").slice(0, 3)}, ${MONTHS[parsed.month - 1]} ${parsed.date}`;
  return now !== null && now.year === parsed.year ? words : `${words}, ${parsed.year}`;
}

/** The first of the month a year on, the same month. */
export const addYears = (day: string, count: number): string => addMonths(day, count * 12);
