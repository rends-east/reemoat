/** Five-field cron read and walked over local dates. It takes no clock: every question carries its own time. */

export class CronError extends Error {
  constructor(
    readonly code: "invalid_cron" | "invalid_timezone",
    message: string,
  ) {
    super(message);
  }
}

export interface Cron {
  /** The zone a `TZ=` or `CRON_TZ=` prefix named; it wins over the one asked with. */
  readonly zone: string | null;
  /** The first time after `after`, or null where there is none within five years. */
  next(after: number, zone?: string): number | null;
}

const DAY = 24 * 60 * 60_000;
const MINUTE = 60_000;
const YEARS_DAYS = 5 * 366;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const formats = new Map<string, Intl.DateTimeFormat>();

function format(zone: string): Intl.DateTimeFormat {
  let held = formats.get(zone);
  if (held === undefined) {
    try {
      held = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch {
      // Intl refuses a name it does not know.
      throw new CronError("invalid_timezone", "that is not a time zone");
    }
    if (formats.size < 1_000) formats.set(zone, held);
  }
  return held;
}

export function isZone(zone: string): boolean {
  if (zone.length === 0 || zone.length > 100 || !/^[A-Za-z]/.test(zone)) return false;
  try {
    format(zone);
    return true;
  } catch {
    return false;
  }
}

/** What clocks in `zone` show at `at`, as if that reading were UTC. */
export function wallOf(at: number, zone: string): number {
  const read: Record<string, number> = {};
  for (const part of format(zone).formatToParts(at)) if (part.type !== "literal") read[part.type] = Number(part.value);
  return Date.UTC(read["year"]!, read["month"]! - 1, read["day"]!, read["hour"]!, read["minute"]!, read["second"]!);
}

const offsetAt = (at: number, zone: string): number => wallOf(at, zone) - (at - (((at % 1_000) + 1_000) % 1_000));

/** The instants a wall reading stands for: none where clocks jumped over it, two where they went back. */
function instants(wall: number, zone: string, before: number, after: number): number[] {
  const found = [...new Set([before, after, offsetAt(wall - before, zone), offsetAt(wall - after, zone)])]
    .map((offset) => ({ at: wall - offset, offset }))
    .filter((one) => offsetAt(one.at, zone) === one.offset)
    .map((one) => one.at);
  return [...new Set(found)].sort((a, b) => a - b);
}

/** The moment clocks jumped over `wall`. */
function jumpOver(wall: number, zone: string, before: number, after: number): number {
  let low = wall - Math.max(before, after);
  let high = wall - Math.min(before, after);
  const old = offsetAt(low, zone);
  while (high - low > MINUTE) {
    const middle = low + Math.floor((high - low) / 2 / MINUTE) * MINUTE;
    if (offsetAt(middle, zone) === old) low = middle;
    else high = middle;
  }
  return high;
}

function field(text: string, min: number, max: number, names: string[] = [], base = 0): number[] {
  const bad = (): CronError => new CronError("invalid_cron", `cannot read the field ${JSON.stringify(text.slice(0, 40))}`);
  const value = (read: string, end: boolean): number => {
    const named = names.indexOf(read.toLowerCase());
    // A range that ends on Sunday ends the week.
    if (named >= 0) return end && base === 0 && names === WEEKDAYS && named === 0 ? 7 : named + base;
    if (!/^\d{1,4}$/.test(read)) throw bad();
    return Number(read);
  };
  const found = new Set<number>();
  for (const part of text.split(",")) {
    const [range, step, more] = part.split("/") as [string, string?, string?];
    if (more !== undefined || (step !== undefined && !/^\d{1,4}$/.test(step))) throw bad();
    const by = step === undefined ? 1 : Number(step);
    let from = min;
    let to = max;
    if (range !== "*") {
      const [first, last, third] = range.split("-") as [string, string?, string?];
      if (third !== undefined) throw bad();
      from = value(first, false);
      to = last !== undefined ? value(last, true) : step === undefined ? from : max;
    }
    if (by < 1 || from < min || to > max || from > to) throw bad();
    for (let one = from; one <= to; one += by) found.add(one);
  }
  return [...found].sort((a, b) => a - b);
}

/** Throws a `CronError` for what is not a five-field line, or names no time zone. */
export function parse(expression: string): Cron {
  if (expression.length > 256) throw new CronError("invalid_cron", "a schedule is at most 256 characters");
  let text = expression.trim();
  let zone: string | null = null;
  const prefix = /^(?:CRON_TZ|TZ)=(\S*)\s*/.exec(text);
  if (prefix !== null) {
    zone = prefix[1] as string;
    if (!isZone(zone)) throw new CronError("invalid_timezone", "that is not a time zone");
    text = text.slice(prefix[0].length);
  }
  const fields = text.split(/\s+/);
  if (fields.length !== 5) throw new CronError("invalid_cron", "a schedule has five fields: minute hour day month weekday");
  const [minute, hour, date, month, weekday] = fields as [string, string, string, string, string];
  const minutes = field(minute, 0, 59);
  const hours = field(hour, 0, 23);
  const dates = new Set(field(date, 1, 31));
  const months = new Set(field(month, 1, 12, MONTHS, 1));
  const weekdays = new Set(field(weekday, 0, 7, WEEKDAYS).map((one) => one % 7));
  const eitherDay = !date.startsWith("*") && !weekday.startsWith("*");
  // With the hour and the minute both named, a skipped time still happens and a repeated one happens once.
  const fixed = !/[*/]/.test(`${minute} ${hour}`);

  const matches = (day: number): boolean => {
    const read = new Date(day);
    if (!months.has(read.getUTCMonth() + 1)) return false;
    const byDate = dates.has(read.getUTCDate());
    const byWeek = weekdays.has(read.getUTCDay());
    return eitherDay ? byDate || byWeek : byDate && byWeek;
  };

  /** The earliest instant after `after` among this local day's times. */
  const onDay = (day: number, after: number, where: string): number | null => {
    const before = offsetAt(day - DAY, where);
    const later = offsetAt(day + 2 * DAY, where);
    let best: number | null = null;
    for (const h of hours) {
      for (const m of minutes) {
        const wall = day + h * 3_600_000 + m * MINUTE;
        if (wall - Math.min(before, later) <= after) continue;
        let at: number[];
        if (before === later) at = [wall - before];
        else {
          at = instants(wall, where, before, later);
          if (fixed) at = at.length === 0 ? [jumpOver(wall, where, before, later)] : [at[0] as number];
        }
        for (const one of at) if (one > after && (best === null || one < best)) best = one;
        if (best !== null && before === later) return best;
      }
    }
    return best;
  };

  return {
    zone,
    next(after, asked = "UTC") {
      const where = zone ?? asked;
      const start = Math.floor(wallOf(after, where) / DAY) * DAY - DAY;
      for (let day = start; day <= start + YEARS_DAYS * DAY; day += DAY) {
        if (!matches(day)) continue;
        const found = onDay(day, after, where);
        if (found !== null) return found;
      }
      return null;
    },
  };
}
