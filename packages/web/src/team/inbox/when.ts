/** When a snooze ends: the offered moments and the typed ones, on the reader's clock; no React, so the checks can run it. */
import { today, zoneInput, zoneOf, zoneTime } from "../prefs.js";

export interface When {
  label: string;
  at: number;
}

const HOUR = 3_600_000;
const YEAR = 366 * 86_400_000;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const noon = (day: string): Date => new Date(`${day}T12:00:00Z`);
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
function plus(day: string, days: number): string {
  const date = noon(day);
  date.setUTCDate(date.getUTCDate() + days);
  return dayOf(date);
}

const clock = (hour: number, minute = 0): string => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
const at = (day: string, time: string): number => zoneTime(`${day}T${time}`);
const nextMonday = (day: string): string => plus(day, (8 - noon(day).getUTCDay()) % 7 || 7);

function inAMonth(day: string): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return dayOf(new Date(Date.UTC(year, month, Math.min(date, last), 12)));
}

/** In order of time; a moment past, or one a choice before it already names, is left out. */
export function snoozeChoices(now: number): When[] {
  const day = today(now);
  // Named moments first, so that of two equal ones the name stays.
  const all: When[] = [
    { label: "This morning", at: at(day, "09:00") },
    { label: "This evening", at: at(day, "18:00") },
    { label: "Tomorrow", at: at(plus(day, 1), "09:00") },
    { label: "Next week", at: at(nextMonday(day), "09:00") },
    { label: "In an hour", at: now + HOUR },
    { label: "In 3 hours", at: now + 3 * HOUR },
    { label: "In a month", at: at(inAMonth(day), "09:00") },
  ];
  const minute = (time: number): number => Math.floor(time / 60_000);
  const kept: When[] = [];
  for (const one of all) if (one.at > now && !kept.some((other) => minute(other.at) === minute(one.at))) kept.push(one);
  return kept.sort((a, b) => a.at - b.at);
}

/** The one of a list a word names, whole or by at least its first three letters. */
const named = (list: readonly string[], word: string): number => (word.length < 3 ? -1 : list.findIndex((one) => one.startsWith(word) || (word === "sept" && one === "september")));

/** `3pm`, `3:30 pm`, `15:30`; null for anything else, a bare number too. */
function timeOf(words: string): string | null {
  const found = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(words);
  if (found === null || (found[2] === undefined && found[3] === undefined)) return null;
  let hour = Number(found[1]);
  const minute = Number(found[2] ?? 0);
  if (found[3] !== undefined) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (found[3] === "pm" ? 12 : 0);
  }
  return hour > 23 || minute > 59 ? null : clock(hour, minute);
}

function relative(words: string, now: number): number | null {
  const found = /^(\d+|an?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|wk|wks|weeks?|mo|months?)$/.exec(words);
  if (found === null) return null;
  const count = /^\d/.test(found[1]!) ? Number(found[1]) : 1;
  const unit = found[2]!;
  if (count < 1 || count > 100_000) return null;
  if (unit.startsWith("mo")) {
    let day = today(now);
    for (let step = 0; step < count && step <= 12; step += 1) day = inAMonth(day);
    return count > 12 ? null : at(day, "09:00");
  }
  if (unit.startsWith("m")) return now + count * 60_000;
  if (unit.startsWith("h")) return now + count * HOUR;
  const days = count * (unit.startsWith("w") ? 7 : 1);
  return days > 366 ? null : at(plus(today(now), days), "09:00");
}

interface Day {
  day: string;
  /** What an hour already past does: the next day, or the next week. */
  roll: 0 | 1 | 7;
  time?: string;
}

function dayNamed(words: string, now: number): Day | null {
  const day = today(now);
  if (words === "" || words === "today") return { day, roll: 1 };
  if (words === "tonight") return { day, roll: 1, time: "18:00" };
  if (words === "tomorrow" || words === "tmrw") return { day: plus(day, 1), roll: 0 };
  if (words === "next week") return { day: nextMonday(day), roll: 0 };
  const week = /^(next\s+)?([a-z]+)$/.exec(words);
  if (week !== null) {
    const weekday = named(WEEKDAYS, week[2]!);
    if (weekday < 0) return null;
    const ahead = (weekday - noon(day).getUTCDay() + 7) % 7;
    if (week[1] === undefined) return { day: plus(day, ahead), roll: 7 };
    // "next friday" is the Friday of the week that begins on the coming Monday.
    return { day: plus(nextMonday(day), (weekday + 6) % 7), roll: 0 };
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(words);
  if (iso !== null) return Number.isNaN(noon(words).getTime()) || dayOf(noon(words)) !== words ? null : { day: words, roll: 0 };
  const dated = /^(?:([a-z]+)\.?\s*(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)?\s*([a-z]+)\.?)(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/.exec(words);
  if (dated === null) return null;
  const month = named(MONTHS, dated[1] ?? dated[4]!);
  const date = Number(dated[2] ?? dated[3]);
  if (month < 0) return null;
  const spelled = (year: number): string | null => {
    const made = new Date(Date.UTC(year, month, date, 12));
    return made.getUTCDate() === date ? dayOf(made) : null;
  };
  if (dated[5] !== undefined) {
    const found = spelled(Number(dated[5]));
    return found === null ? null : { day: found, roll: 0 };
  }
  const year = Number(day.slice(0, 4));
  const here = spelled(year);
  const found = here !== null && here >= day ? here : spelled(year + 1);
  return found === null ? null : { day: found, roll: 0 };
}

/** What was typed as a moment: a day with no hour is 9:00, an hour already past today is tomorrow's; past or over 366 days is none. */
export function parseWhen(typed: string, now: number): number | null {
  const words = typed.trim().toLowerCase().replace(/\s+/g, " ").replace(/^(in|on) /, "");
  if (words === "") return null;
  const within = (moment: number | null): number | null => (moment !== null && moment > now && moment <= now + YEAR ? moment : null);
  const after = relative(words, now);
  if (after !== null) return within(after);
  // The hour stands last: `fri 3pm`, `25 dec 10:00`, `tomorrow at 15:30`, or alone.
  const tail = /^(?:(.*?)(?:\s+|^))?(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/.exec(words);
  const hour = tail === null ? null : timeOf(tail[2]!);
  const rest = hour === null ? words : (tail![1] ?? "").replace(/(^| )at$/, "").trim();
  if (rest === "" && hour === null) return null;
  const found = dayNamed(rest, now);
  if (found === null) return null;
  const time = hour ?? found.time ?? "09:00";
  const moment = at(found.day, time);
  return within(moment > now || found.roll === 0 ? moment : at(plus(found.day, found.roll), time));
}

/** The end of a snooze as a toast says it: the hour alone today, else the day before it. */
export function untilWords(until: number, now: number): string {
  const time = zoneInput(until).slice(11);
  if (today(until) === today(now)) return time;
  const near = until - now < 7 * 86_400_000;
  return `${new Date(until).toLocaleDateString("en", near ? { weekday: "short", timeZone: zoneOf() } : { month: "short", day: "numeric", timeZone: zoneOf() })} ${time}`;
}
