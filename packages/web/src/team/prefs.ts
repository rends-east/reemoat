import { clockText, followHours, followZone } from "@reemoat/ui";
import { useSyncExternalStore } from "react";

export const CREATE_FIELDS = ["status", "priority", "labels", "project", "due", "start"] as const;
export type CreateField = (typeof CREATE_FIELDS)[number];
export const CREATE_FIELD_NAME: Record<CreateField, string> = { status: "Status", priority: "Priority", labels: "Labels", project: "Project", due: "Due date", start: "Start date" };

export interface Prefs {
  timeZone: string | null;
  hours24: boolean;
  reply: "now" | "after";
  chatWindow: boolean;
  chatAgent: Readonly<Record<string, string>>;
  images: "thumbnail" | "full";
  foldLong: boolean;
  pinComposer: boolean;
  openTask: "full" | "side";
  createFields: Readonly<Record<CreateField, boolean>>;
}

export const DEFAULT_PREFS: Prefs = {
  timeZone: null,
  hours24: true,
  reply: "after",
  chatWindow: true,
  chatAgent: {},
  images: "thumbnail",
  foldLong: true,
  pinComposer: true,
  openTask: "full",
  createFields: { status: true, priority: true, labels: true, project: true, due: false, start: false },
};

export const PREFS_KEY = "reemoat.team.prefs";

export function knownZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function readPrefs(raw: string | null): Prefs {
  let held: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    if (typeof parsed === "object" && parsed !== null) held = parsed as Record<string, unknown>;
  } catch {}
  const pick = <T extends string>(key: string, among: readonly T[], fallback: T): T => (among.includes(held[key] as T) ? (held[key] as T) : fallback);
  const flag = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
  const zone = held["timeZone"];
  const fields = (typeof held["createFields"] === "object" && held["createFields"] !== null ? held["createFields"] : {}) as Record<string, unknown>;
  return {
    timeZone: typeof zone === "string" && zone !== "" && knownZone(zone) ? zone : null,
    hours24: flag(held["hours24"], DEFAULT_PREFS.hours24),
    reply: pick("reply", ["now", "after"], DEFAULT_PREFS.reply),
    chatWindow: flag(held["chatWindow"], DEFAULT_PREFS.chatWindow),
    chatAgent: Object.fromEntries(Object.entries(typeof held["chatAgent"] === "object" && held["chatAgent"] !== null ? held["chatAgent"] : {}).filter((one): one is [string, string] => typeof one[1] === "string")),
    images: pick("images", ["thumbnail", "full"], DEFAULT_PREFS.images),
    foldLong: flag(held["foldLong"], DEFAULT_PREFS.foldLong),
    pinComposer: flag(held["pinComposer"], DEFAULT_PREFS.pinComposer),
    openTask: pick("openTask", ["full", "side"], DEFAULT_PREFS.openTask),
    createFields: Object.fromEntries(CREATE_FIELDS.map((one) => [one, flag(fields[one], DEFAULT_PREFS.createFields[one])])) as Record<CreateField, boolean>,
  };
}

export const tasksAreDefault = (prefs: Prefs): boolean => prefs.openTask === DEFAULT_PREFS.openTask && CREATE_FIELDS.every((one) => prefs.createFields[one] === DEFAULT_PREFS.createFields[one]);

export const tasksReset = (prefs: Prefs): Prefs => ({ ...prefs, openTask: DEFAULT_PREFS.openTask, createFields: DEFAULT_PREFS.createFields });

export const opensAs = (prefs: Prefs, shift: boolean): "full" | "side" => ((prefs.openTask === "side") !== shift ? "side" : "full");

const listeners = new Set<() => void>();
let held: { raw: string | null; prefs: Prefs } = { raw: null, prefs: DEFAULT_PREFS };
let unstored: string | null = null;

function stored(): string | null {
  try {
    return unstored ?? globalThis.localStorage?.getItem(PREFS_KEY) ?? null;
  } catch {
    return unstored;
  }
}

export function getPrefs(): Prefs {
  const raw = stored();
  if (raw !== held.raw) held = { raw, prefs: readPrefs(raw) };
  return held.prefs;
}

export function setPrefs(change: Partial<Prefs>): void {
  const raw = JSON.stringify({ ...getPrefs(), ...change });
  try {
    globalThis.localStorage?.setItem(PREFS_KEY, raw);
    unstored = null;
  } catch {
    unstored = raw;
  }
  for (const listener of listeners) listener();
}

function listen(listener: () => void): () => void {
  listeners.add(listener);
  globalThis.window?.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    globalThis.window?.removeEventListener("storage", listener);
  };
}

export const usePrefs = (): Prefs => useSyncExternalStore(listen, getPrefs, getPrefs);

const getHours24 = (): boolean => getPrefs().hours24;
export const useHours24 = (): boolean => useSyncExternalStore(listen, getHours24, getHours24);

export const zoneOf = (): string | undefined => getPrefs().timeZone ?? undefined;
export const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export const currentZone = (): string => zoneOf() ?? browserZone();
followZone(zoneOf);
followHours(getHours24);

export function zoneInput(at: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: currentZone(), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const of = (type: Intl.DateTimeFormatPartTypes): string => parts.find((one) => one.type === type)?.value ?? "00";
  return `${of("year")}-${of("month")}-${of("day")}T${of("hour")}:${of("minute")}`;
}

export const today = (now = Date.now()): string => zoneInput(now).slice(0, 10);

export function zoneTime(words: string): number {
  const asked = Date.parse(`${words}Z`);
  if (Number.isNaN(asked)) return NaN;
  const off = (at: number): number => Date.parse(`${zoneInput(at)}Z`) - Math.floor(at / 60_000) * 60_000;
  return asked - off(asked - off(asked));
}

function timeOfDay(at: number, zone: string | undefined): [number, number, number] {
  const parts = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: zone }).formatToParts(at);
  const of = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((one) => one.type === type)?.value);
  return [of("hour"), of("minute"), of("second")];
}

export function clockWords(at: number, zone = zoneOf()): string {
  const [hour, minute] = timeOfDay(at, zone);
  return clockText(hour, minute);
}

export const dayClockWords = (at: number, day: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string =>
  `${new Date(at).toLocaleDateString("en", { ...day, timeZone: zoneOf() })}, ${clockWords(at)}`;

export const fullStamp = (at: number): string =>
  `${new Date(at).toLocaleDateString("en", { dateStyle: "medium", timeZone: zoneOf() })}, ${clockText(...timeOfDay(at, zoneOf()))}`;
