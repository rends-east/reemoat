export const ZONE_CITIES: readonly (readonly [string, string])[] = [
  ["America/Anchorage", "Anchorage"],
  ["America/New_York", "Atlanta;Boston;Charlotte;Miami;New York;Philadelphia;Washington"],
  ["America/Chicago", "Austin;Chicago;Dallas;Houston;Minneapolis;Nashville"],
  ["America/Denver", "Denver;Salt Lake City"],
  ["America/Detroit", "Detroit"],
  ["Pacific/Honolulu", "Honolulu"],
  ["America/Los_Angeles", "Las Vegas;Los Angeles;Portland;San Diego;San Francisco;Seattle"],
  ["America/Phoenix", "Phoenix"],
  ["Europe/Moscow", "Kazan;Krasnodar;Moscow;Nizhny Novgorod;Rostov-on-Don;Saint Petersburg;Sochi"],
  ["Europe/Kaliningrad", "Kaliningrad"],
  ["Europe/Samara", "Samara"],
  ["Europe/Saratov", "Saratov"],
  ["Europe/Volgograd", "Volgograd"],
  ["Asia/Yekaterinburg", "Chelyabinsk;Perm;Tyumen;Ufa;Yekaterinburg"],
  ["Asia/Omsk", "Omsk"],
  ["Asia/Barnaul", "Barnaul"],
  ["Asia/Novosibirsk", "Novosibirsk"],
  ["Asia/Tomsk", "Tomsk"],
  ["Asia/Krasnoyarsk", "Krasnoyarsk"],
  ["Asia/Irkutsk", "Irkutsk"],
  ["Asia/Yakutsk", "Yakutsk"],
  ["Asia/Vladivostok", "Khabarovsk;Vladivostok"],
  ["Asia/Magadan", "Magadan"],
  ["Asia/Sakhalin", "Yuzhno-Sakhalinsk"],
  ["Asia/Kamchatka", "Petropavlovsk-Kamchatsky"],
  ["America/Edmonton", "Calgary;Edmonton"],
  ["America/Halifax", "Halifax"],
  ["America/Toronto", "Montreal;Ottawa;Toronto"],
  ["America/Regina", "Regina"],
  ["America/St_Johns", "St. John's"],
  ["America/Vancouver", "Vancouver"],
  ["America/Winnipeg", "Winnipeg"],
  ["America/Sao_Paulo", "Brasília;Rio de Janeiro;São Paulo"],
  ["America/Fortaleza", "Fortaleza"],
  ["America/Manaus", "Manaus"],
  ["America/Recife", "Recife"],
  ["America/Bahia", "Salvador"],
  ["America/Cancun", "Cancún"],
  ["America/Mexico_City", "Guadalajara;Mexico City"],
  ["America/Monterrey", "Monterrey"],
  ["America/Tijuana", "Tijuana"],
  ["America/Argentina/Buenos_Aires", "Buenos Aires"],
  ["America/Argentina/Cordoba", "Córdoba"],
  ["Australia/Sydney", "Canberra;Sydney"],
  ["Australia/Hobart", "Hobart"],
  ["Asia/Kolkata", "Bengaluru;Chennai;Delhi;Hyderabad;Kolkata;Mumbai"],
  ["Asia/Shanghai", "Beijing;Guangzhou;Shanghai;Shenzhen"],
  ["Asia/Makassar", "Denpasar;Makassar"],
  ["Asia/Jakarta", "Jakarta;Surabaya"],
  ["Asia/Almaty", "Almaty;Astana"],
  ["Europe/Berlin", "Berlin;Frankfurt;Hamburg;Munich"],
  ["Europe/Madrid", "Barcelona;Madrid"],
  ["Europe/Rome", "Milan;Rome"],
  ["Europe/Istanbul", "Ankara;Istanbul"],
  ["Europe/Kyiv", "Kharkiv;Kyiv;Odesa"],
  ["Europe/Warsaw", "Kraków;Warsaw;Wrocław"],
  ["Europe/London", "Birmingham;London;Manchester"],
  ["Europe/Paris", "Lyon;Marseille;Paris"],
  ["Asia/Tokyo", "Osaka;Tokyo;Yokohama"],
];

const KEY = "reemoat.zoneCities";

const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);

function kept(): Record<string, unknown> {
  try {
    const read: unknown = JSON.parse(storage()?.getItem(KEY) ?? "null");
    return typeof read === "object" && read !== null && !Array.isArray(read) ? (read as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function keptCity(zone: string): string | null {
  const city = kept()[zone];
  return typeof city === "string" && ZONE_CITIES.some(([one, cities]) => one === zone && cities.split(";").includes(city)) ? city : null;
}

export function keepCity(zone: string, city: string | null): void {
  const next = kept();
  if (city === null) delete next[zone];
  else next[zone] = city;
  try {
    storage()?.setItem(KEY, JSON.stringify(next));
  } catch {
    return;
  }
}

export function wipeZoneCities(): void {
  try {
    storage()?.removeItem(KEY);
  } catch {
    return;
  }
}
