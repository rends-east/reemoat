// A workspace's own fields of a task: what each may hold and how a change of one is judged. The team server and the demo both read this.

export const PROPERTY_TYPES = ["select", "number", "date", "text", "checkbox", "person", "link"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const PROPERTY_LIMITS = { living: 20, name: 32, options: 50, option: 32, text: 500, link: 2000 } as const;

/** The names of a task's own fields, which a property may not take. */
export const PROPERTY_RESERVED = ["Status", "Priority", "Assignee", "Labels", "Project", "Parent", "Start date", "Due date", "Creator", "Created", "Updated"] as const;

export type PropertyValue = string | number | boolean;
export type PropertyValues = Record<string, PropertyValue>;

export interface PropertyOption {
  id: string;
  name: string;
  color: string;
  /** How many tasks have it; left out of the feed. */
  tasks?: number;
}

export interface TeamProperty {
  id: string;
  name: string;
  type: PropertyType;
  /** Of a select, in their order; else empty. */
  options: PropertyOption[];
  position: number;
  archived: boolean;
  /** How many tasks have a value; left out of the feed. */
  tasks?: number;
}

export interface PropertyRefused {
  ok: false;
  status: 400 | 409;
  code: string;
  error: string;
  detail?: Record<string, unknown>;
}

export type PropertyRead<T> = { ok: true; value: T } | PropertyRefused;

const refused = (status: 400 | 409, code: string, error: string, detail?: Record<string, unknown>): PropertyRefused => ({ ok: false, status, code, error, ...(detail === undefined ? {} : { detail }) });

const folded = (words: string): string => words.trim().toLowerCase();

const line = (value: unknown): string => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim() : "");

export const propertiesFull = (living: number): PropertyRefused | null =>
  living >= PROPERTY_LIMITS.living ? refused(409, "too_many_properties", `a workspace has at most ${PROPERTY_LIMITS.living} properties`) : null;

/** A name no other living property has, whatever its case, and none of the task's own. */
export function readPropertyName(raw: unknown, living: readonly { id: string; name: string }[], except: string | null): PropertyRead<string> {
  const name = line(raw);
  if (name.length === 0 || name.length > PROPERTY_LIMITS.name) return refused(400, "bad_name", `a name is 1 to ${PROPERTY_LIMITS.name} characters`);
  if (PROPERTY_RESERVED.some((one) => folded(one) === folded(name))) return refused(409, "name_reserved", `${name} is a field every task has`);
  if (living.some((one) => one.id !== except && folded(one.name) === folded(name))) return refused(409, "property_exists", "there is a property of that name");
  return { ok: true, value: name };
}

/** The whole list, by id, in its order; one without an id is new. One in use is not taken away. */
export function readPropertyOptions(
  type: PropertyType,
  raw: unknown,
  held: readonly PropertyOption[],
  colors: readonly string[],
  used: (optionId: string) => number,
  newId: () => string,
): PropertyRead<PropertyOption[]> {
  const bad = (why: string): PropertyRefused => refused(400, "bad_options", why);
  if (raw === undefined || raw === null) raw = [];
  if (!Array.isArray(raw)) return bad("options must be a list");
  if (type !== "select") return raw.length === 0 ? { ok: true, value: [] } : bad("only a select has options");
  if (raw.length > PROPERTY_LIMITS.options) return bad(`at most ${PROPERTY_LIMITS.options} options`);
  const read: PropertyOption[] = [];
  for (const one of raw as unknown[]) {
    if (typeof one !== "object" || one === null) return bad("an option has a name and a color");
    const { id, name: said, color } = one as { id?: unknown; name?: unknown; color?: unknown };
    const name = line(said);
    if (name.length === 0 || name.length > PROPERTY_LIMITS.option) return bad(`an option's name is 1 to ${PROPERTY_LIMITS.option} characters`);
    if (read.some((other) => folded(other.name) === folded(name))) return refused(409, "option_exists", "there is an option of that name");
    const before = held.find((other) => other.id === id);
    if (id !== undefined && (before === undefined || read.some((other) => other.id === id))) return bad("there is no such option");
    const shade = color ?? before?.color ?? "gray";
    if (typeof shade !== "string" || !colors.includes(shade)) return bad(`a color is one of ${colors.join(", ")}`);
    read.push({ id: before?.id ?? newId(), name, color: shade });
  }
  for (const gone of held) {
    const count = read.some((one) => one.id === gone.id) ? 0 : used(gone.id);
    if (count > 0) return refused(409, "option_in_use", `${count} ${count === 1 ? "task has" : "tasks have"} it`, { id: gone.id, name: gone.name, tasks: count });
  }
  return { ok: true, value: read };
}

export interface PropertyPerson {
  id: string;
  name: string;
  email?: string | null;
}

/** A living property by its id, else by its name whatever the case. */
export const findProperty = <T extends { id: string; name: string; archived: boolean }>(properties: readonly T[], ref: string): T | undefined =>
  properties.find((one) => !one.archived && one.id === ref) ?? properties.find((one) => !one.archived && folded(one.name) === folded(ref));

export const noProperty = (properties: readonly { name: string; archived: boolean }[], ref: string): PropertyRefused => {
  const names = properties.filter((one) => !one.archived).map((one) => one.name);
  return refused(400, "bad_property", `there is no property ${JSON.stringify(ref)}; ${names.length === 0 ? "there are none" : `there are: ${names.join(", ")}`}`);
};

function isLink(value: string): boolean {
  if (value.length > PROPERTY_LIMITS.link || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** A value as it is kept; null clears. An option goes by id or name, a person by id, address or name. */
export function readPropertyValue(property: Pick<TeamProperty, "id" | "name" | "type" | "options">, raw: unknown, people: readonly PropertyPerson[]): PropertyRead<PropertyValue | null> {
  const bad = (why: string): PropertyRefused => refused(400, "bad_value", `${property.name} ${why}`, { propertyId: property.id });
  const value = (read: PropertyValue | null): PropertyRead<PropertyValue | null> => ({ ok: true, value: read });
  if (raw === null || (raw === "" && property.type !== "checkbox")) return value(null);
  switch (property.type) {
    case "number":
      return typeof raw === "number" && Number.isFinite(raw) ? value(raw) : bad("is a number");
    case "checkbox":
      return typeof raw === "boolean" ? value(raw) : bad("is true or false");
    case "date":
      return typeof raw === "string" && isDate(raw) ? value(raw) : bad("is a date, YYYY-MM-DD");
    case "text": {
      if (typeof raw !== "string") return bad("is text");
      const text = raw.replace(/\u0000/g, "").trim();
      return text.length > PROPERTY_LIMITS.text ? bad(`is at most ${PROPERTY_LIMITS.text} characters`) : value(text === "" ? null : text);
    }
    case "link": {
      const link = typeof raw === "string" ? raw.trim() : "";
      return isLink(link) ? value(link) : bad("is an http or https address with no name and password in it");
    }
    case "select": {
      const found = typeof raw === "string" ? (property.options.find((one) => one.id === raw) ?? property.options.find((one) => folded(one.name) === folded(raw))) : undefined;
      return found === undefined ? bad(property.options.length === 0 ? "has no options" : `is one of: ${property.options.map((one) => one.name).join(", ")}`) : value(found.id);
    }
    case "person": {
      if (typeof raw !== "string") return bad("is a member of the workspace");
      const byId = people.find((one) => one.id === raw) ?? people.find((one) => one.email != null && folded(one.email) === folded(raw));
      const named = byId === undefined ? people.filter((one) => folded(one.name) === folded(raw)) : [byId];
      if (named.length > 1) return bad(`could be several people called ${raw}: say the address`);
      return named[0] === undefined ? bad("is a member of the workspace") : value(named[0].id);
    }
  }
}

/** A value in words, as the history and an agent have it. */
export function propertyWords(property: Pick<TeamProperty, "type" | "options">, value: PropertyValue, people: readonly PropertyPerson[]): string {
  if (property.type === "select") return property.options.find((one) => one.id === value)?.name ?? String(value);
  if (property.type === "person") {
    const found = people.find((one) => one.id === value);
    return found?.name || found?.email || "Somebody";
  }
  if (property.type === "checkbox") return value === true ? "Yes" : "No";
  return String(value);
}
