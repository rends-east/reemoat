import { QuietPick, type DropdownItem } from "@reemoat/ui";
import { useMemo, useState, type ReactNode } from "react";
import { browserZone } from "./prefs.js";
import { keepCity, keptCity, ZONE_CITIES } from "./zoneCities.js";
import { ZONE_COUNTRIES } from "./zoneCountries.js";

const MAIN = [
  "Pacific/Pago_Pago", "Pacific/Honolulu", "America/Anchorage", "America/Los_Angeles", "America/Vancouver", "America/Phoenix", "America/Denver", "America/Chicago", "America/Mexico_City",
  "America/New_York", "America/Toronto", "America/Havana", "America/Panama", "America/Bogota", "America/Lima", "America/Caracas", "America/Halifax", "America/Santiago", "America/St_Johns",
  "America/Sao_Paulo", "America/Argentina/Buenos_Aires", "America/Montevideo", "America/Nuuk", "Atlantic/Azores", "Atlantic/Cape_Verde", "UTC", "Atlantic/Reykjavik", "Europe/London",
  "Europe/Dublin", "Europe/Lisbon", "Africa/Casablanca", "Africa/Lagos", "Africa/Algiers", "Europe/Paris", "Europe/Berlin", "Europe/Madrid", "Europe/Rome", "Europe/Amsterdam",
  "Europe/Brussels", "Europe/Zurich", "Europe/Vienna", "Europe/Prague", "Europe/Budapest", "Europe/Belgrade", "Europe/Stockholm", "Europe/Oslo", "Europe/Copenhagen", "Europe/Warsaw",
  "Europe/Athens", "Europe/Helsinki", "Europe/Riga", "Europe/Vilnius", "Europe/Tallinn", "Europe/Bucharest", "Europe/Sofia", "Europe/Chisinau", "Europe/Kyiv", "Africa/Cairo",
  "Asia/Jerusalem", "Africa/Johannesburg", "Europe/Istanbul", "Europe/Moscow", "Europe/Minsk", "Africa/Nairobi", "Asia/Riyadh", "Asia/Baghdad", "Asia/Kuwait", "Asia/Qatar",
  "Asia/Tbilisi", "Asia/Dubai", "Asia/Baku", "Asia/Yerevan", "Europe/Samara", "Asia/Tehran", "Asia/Kabul", "Asia/Tashkent", "Asia/Karachi", "Asia/Yekaterinburg", "Asia/Kolkata",
  "Asia/Colombo", "Asia/Kathmandu", "Asia/Almaty", "Asia/Dhaka", "Asia/Yangon", "Asia/Bangkok", "Asia/Jakarta", "Asia/Ho_Chi_Minh", "Asia/Novosibirsk", "Asia/Krasnoyarsk",
  "Asia/Singapore", "Asia/Shanghai", "Asia/Hong_Kong", "Asia/Kuala_Lumpur", "Asia/Manila", "Asia/Taipei", "Australia/Perth", "Asia/Irkutsk", "Asia/Tokyo", "Asia/Seoul", "Asia/Yakutsk",
  "Australia/Adelaide", "Australia/Darwin", "Australia/Sydney", "Australia/Brisbane", "Australia/Melbourne", "Asia/Vladivostok", "Pacific/Guam", "Pacific/Noumea", "Pacific/Auckland",
  "Pacific/Fiji", "Pacific/Tongatapu", "Pacific/Apia",
];

const NEWER: Record<string, string> = {
  "Etc/UTC": "UTC", "Etc/GMT": "UTC", GMT: "UTC", "Asia/Calcutta": "Asia/Kolkata", "Europe/Kiev": "Europe/Kyiv", "America/Coral_Harbour": "America/Atikokan", "Asia/Saigon": "Asia/Ho_Chi_Minh", "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon", "America/Godthab": "America/Nuuk", "Atlantic/Faeroe": "Atlantic/Faroe", "Africa/Asmera": "Africa/Asmara", "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei", "Pacific/Truk": "Pacific/Chuuk", "America/Buenos_Aires": "America/Argentina/Buenos_Aires", "America/Catamarca": "America/Argentina/Catamarca",
  "America/Cordoba": "America/Argentina/Cordoba", "America/Jujuy": "America/Argentina/Jujuy", "America/Mendoza": "America/Argentina/Mendoza",
  "America/Indianapolis": "America/Indiana/Indianapolis", "America/Louisville": "America/Kentucky/Louisville",
};

const CITY: Record<string, string> = {
  "Asia/Kolkata": "Delhi", "America/Sao_Paulo": "São Paulo", "America/St_Johns": "St. John's", "America/Panama": "Panama City", "Asia/Ho_Chi_Minh": "Ho Chi Minh City",
  "Asia/Kuwait": "Kuwait City", "Asia/Qatar": "Doha", "Pacific/Fiji": "Suva", "Pacific/Tongatapu": "Nukualofa", "America/Argentina/Cordoba": "Córdoba", "America/Cancun": "Cancún",
};

const SHORT: Record<string, string> = { US: "United States", GB: "United Kingdom", AE: "UAE", HK: "Hong Kong", MO: "Macao", KR: "South Korea", CZ: "Czechia", MM: "Myanmar", CD: "Congo", CG: "Congo", PS: "Palestine" };

const ALSO: Record<string, readonly string[]> = { US: ["usa", "us", "america"], GB: ["uk", "britain", "england"], AE: ["emirates", "united arab emirates"], KR: ["korea"], CZ: ["czech republic"] };

const CODES = new Map(ZONE_COUNTRIES.flatMap(([code, zones]) => zones.split(" ").map((zone): [string, string] => [zone, code])));

const regions = new Intl.DisplayNames(["en"], { type: "region" });

const newer = (zone: string): string => NEWER[zone] ?? zone;

export const sameZone = (one: string, other: string): boolean => newer(one) === newer(other);

export const ownWords = (zone: string): string => CITY[newer(zone)] ?? newer(zone).split("/").at(-1)!.replaceAll("_", " ");

export const zoneWords = (zone: string): string => keptCity(newer(zone)) ?? ownWords(zone);

const codeOf = (zone: string): string => CODES.get(newer(zone)) ?? "";

export function zoneCountry(zone: string): string {
  const code = codeOf(zone);
  return code === "" ? "" : (SHORT[code] ?? regions.of(code) ?? "");
}

const offsets = new Map<string, string>();

export function offsetWords(zone: string, at: number): string {
  const key = `${zone} ${Math.floor(at / 3_600_000)}`;
  let words = offsets.get(key);
  if (words === undefined) {
    try {
      const parts = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(at);
      words = (parts.find((one) => one.type === "timeZoneName")?.value ?? "").replace("GMT", "UTC").replace(/^UTC$/, "UTC+0");
    } catch {
      words = "";
    }
    offsets.set(key, words);
  }
  return words;
}

interface Zone {
  zone: string;
  value: string;
  country: string;
  city: string;
  offset: string;
  extra?: boolean;
}

const plain = (words: string): string => words.normalize("NFD").replace(/\p{M}/gu, "").replaceAll("_", " ").toLowerCase();

const nameOf = (one: Zone): string => (one.country === "" || one.country === one.city ? one.city : `${one.country}, ${one.city}`);

const byName = (a: Zone, b: Zone): number => plain(nameOf(a)).localeCompare(plain(nameOf(b)), "en");

function zonesFor(browser: string, chosen: string | null, at: number, named: boolean): { first: Zone | null; shown: Zone[]; rest: Zone[] } {
  const listed = new Map(Intl.supportedValuesOf("timeZone").map((one) => [newer(one), one]));
  const picked = chosen === null || chosen === "" ? null : chosen;
  const own = (name: string): string => (picked !== null && sameZone(picked, name) ? picked : (listed.get(newer(name)) ?? name));
  const zone = (name: string): Zone => ({ zone: newer(name), value: own(name), country: zoneCountry(name), city: ownWords(name), offset: offsetWords(own(name), at) });
  const city = (name: string, words: string): Zone => (words === ownWords(name) ? zone(name) : { ...zone(name), value: `${own(name)}|${words}`, city: words, extra: true });
  const first = named ? { ...zone(browser), value: "" } : null;
  const apart = named ? newer(browser) : null;
  const usual = new Set([...MAIN, ...(picked === null ? [] : [picked]), browser].map(newer));
  if (apart !== null) usual.delete(apart);
  const taken = new Set(first === null ? [] : [plain(nameOf(first))]);
  const once = (one: Zone): boolean => {
    const name = plain(nameOf(one));
    if (taken.has(name)) return false;
    taken.add(name);
    return true;
  };
  const cities = ZONE_CITIES.flatMap(([name, words]) => words.split(";").map((one) => city(name, one)));
  const shown = [...[...usual].map(zone), ...cities].filter(once).sort(byName);
  const rest = [...listed.values()].filter((one) => !usual.has(newer(one)) && newer(one) !== apart).map(zone).filter(once).sort(byName);
  return { first, shown, rest };
}

const row = (one: Zone): DropdownItem<string> => ({ value: one.value, label: `${one.value === "" ? "Browser: " : ""}${nameOf(one)}`, figure: one.offset });

export function zoneRow(items: readonly DropdownItem<string>[], zone: string): string {
  const city = keptCity(newer(zone));
  const of = (one: DropdownItem<string>): [string, string] => {
    const [name = "", words = ownWords(name)] = one.value.split("|");
    return [name, words];
  };
  const same = items.filter((one) => one.value !== "" && sameZone(of(one)[0], zone));
  return (same.find((one) => of(one)[1] === city) ?? same.find((one) => !one.value.includes("|")))?.value ?? zone;
}

export function takeZone(row: string, browser: string): string {
  const [zone = "", city] = row.split("|");
  keepCity(newer(zone === "" ? browser : zone), city ?? null);
  return zone;
}

export function zoneItems(browser: string, chosen: string | null, at: number, named = true): DropdownItem<string>[] {
  const { first, shown } = zonesFor(browser, chosen, at, named);
  return [...(first === null ? [] : [first]), ...shown].map(row);
}

export function findZones(query: string, browser: string, chosen: string | null, at: number, named = true): DropdownItem<string>[] {
  const needle = plain(query.trim());
  const { first, shown, rest } = zonesFor(browser, chosen, at, named);
  const all = [...shown, ...rest].sort(byName);
  const lead = (match: (one: Zone) => boolean): Zone[] => (first !== null && match(first) ? [first] : []);
  const offset = /^(?:utc|gmt)?\s*([+\-−])\s*0?(\d{1,2}(?::\d{0,2})?)$/.exec(needle);
  if (offset !== null) {
    const asked = `UTC${offset[1] === "+" ? "+" : "-"}${offset[2]}`;
    const at = (one: Zone): boolean => one.offset === asked || one.offset.startsWith(asked.includes(":") ? asked : `${asked}:`);
    return [...lead(at), ...all.filter(at)].map(row);
  }
  const also = (one: Zone): readonly string[] => ALSO[codeOf(one.zone)] ?? [];
  const words = (one: Zone): string => plain([one.country, one.city, ...also(one), ...(one.extra ? [] : [one.zone, ...Object.keys(NEWER).filter((old) => NEWER[old] === one.zone)])].join(" "));
  const rank = (one: Zone): number => (plain(one.city).startsWith(needle) || plain(one.country).startsWith(needle) || also(one).includes(needle) ? 0 : 1);
  const matches = (one: Zone): boolean => words(one).includes(needle);
  const found = all.filter(matches);
  return [...lead(matches), ...[0, 1].flatMap((place) => found.filter((one) => rank(one) === place))].map(row);
}

export function ZonePick({ value, onChange }: { value: string; onChange: (next: string) => void }): ReactNode {
  const items = useMemo(() => zoneItems(browserZone(), value, Date.now(), false), [value]);
  const [, setTaken] = useState(0);
  return (
    <QuietPick
      label="Time zone"
      look="words"
      align="right"
      search
      wide
      value={zoneRow(items, value)}
      items={items}
      find={(query) => findZones(query, browserZone(), value, Date.now(), false)}
      onChange={(row) => {
        const next = takeZone(row, browserZone());
        setTaken((count) => count + 1);
        onChange(next);
      }}
      trigger={<span className="truncate">{zoneWords(value)}</span>}
    />
  );
}
