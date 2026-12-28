/** A workspace's properties as the page reads them; no React, so the checks can run it. */
import { PROPERTY_LIMITS, propField, propId, readPropertyValue, type PropField } from "@reemoat/protocol";
import { dayText } from "../../ui/kit/days";
import type { Member, PropertyType, PropertyValue, TeamProperty } from "../types";

export const TYPE_NAME: Record<PropertyType, string> = { select: "Select", number: "Number", date: "Date", text: "Text", checkbox: "Checkbox", person: "Person", link: "Link" };

const byPosition = (a: TeamProperty, b: TeamProperty): number => a.position - b.position;

export const living = (all: readonly TeamProperty[]): TeamProperty[] => all.filter((one) => !one.archived).sort(byPosition);
export const archived = (all: readonly TeamProperty[]): TeamProperty[] => all.filter((one) => one.archived).sort(byPosition);

/** The living property a `prop:` field names. */
export function propertyOf(all: readonly TeamProperty[], field: string): TeamProperty | undefined {
  const id = propId(field);
  return id === null ? undefined : all.find((one) => one.id === id && !one.archived);
}

export const fieldsOf = (all: readonly TeamProperty[], types?: readonly PropertyType[]): PropField[] =>
  living(all).filter((one) => types === undefined || types.includes(one.type)).map((one) => propField(one.id));

export const SORTED_TYPES: readonly PropertyType[] = ["number", "date", "text", "select"];

export const personWords = (members: readonly Member[], id: string): string => {
  const found = members.find((one) => one.userId === id);
  return found?.name || found?.email || "Somebody";
};

/** A link without its scheme and its last slash. */
export const linkWords = (link: string): string => link.replace(/^https?:\/\//i, "").replace(/\/$/, "");

export function valueWords(property: TeamProperty, value: PropertyValue, members: readonly Member[], today: string): string {
  if (property.type === "select") return property.options.find((one) => one.id === value)?.name ?? "Unknown";
  if (property.type === "person") return personWords(members, String(value));
  if (property.type === "checkbox") return value === true ? "Yes" : "No";
  if (property.type === "date") return dayText(String(value), today);
  if (property.type === "link") return linkWords(String(value));
  return String(value);
}

export type Typed = { ok: true; value: PropertyValue | null } | { ok: false; error: string };

/** What was typed into a number, a text or a link, judged as the server does; empty clears. */
export function typed(property: TeamProperty, words: string): Typed {
  const trimmed = words.trim();
  if (trimmed === "") return { ok: true, value: null };
  const raw = property.type === "number" ? Number(trimmed.replace(",", ".")) : trimmed;
  const read = readPropertyValue(property, raw, []);
  return read.ok ? { ok: true, value: read.value } : { ok: false, error: read.error };
}

export const maxTyped = (type: PropertyType): number => (type === "link" ? PROPERTY_LIMITS.link : type === "text" ? PROPERTY_LIMITS.text : 30);
