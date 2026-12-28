/** The time zone list: the browser's, the chosen one, a dozen known cities west to east, then all; a zone is found by its name or its offset. */
export interface ZoneItem {
  value: string;
  label: string;
  description: string;
  group: string | null;
}

const CITIES = [
  "America/Los_Angeles", "America/Chicago", "America/New_York", "America/Sao_Paulo", "Europe/London", "Europe/Berlin",
  "Europe/Moscow", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney",
];

export const zoneWords = (zone: string): string => zone.replaceAll("_", " ");

/** `UTC+4`, as the zone stands at that moment. */
export function offsetWords(zone: string, at: number): string {
  const part = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(at).find((one) => one.type === "timeZoneName");
  return (part?.value ?? "").replace("GMT", "UTC");
}

/** The empty value is the browser's own. */
export function zoneItems(browser: string, chosen: string | null, at: number): ZoneItem[] {
  const all = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];
  const item = (zone: string, group: string | null, value = zone, label = zoneWords(zone)): ZoneItem => ({ value, label, description: offsetWords(zone, at), group });
  const shown = new Set(chosen === null ? [] : [chosen]);
  return [
    item(browser, null, "", `Browser: ${zoneWords(browser)}`),
    ...(chosen === null ? [] : [item(chosen, "Chosen")]),
    ...CITIES.filter((one) => !shown.has(one)).map((one) => item(one, "Cities")),
    ...all.filter((one) => !shown.has(one) && !CITIES.includes(one)).map((one) => item(one, "All")),
  ];
}
