import { readFileSync } from "node:fs";
import { check, storage } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";

const { ACTIONS, capsOf, chorded, keysOf, matches, pressOf, taskKeyOf } = await import("../src/team/shortcuts.js");
const { PREFS_KEY, DEFAULT_PREFS, opensAs, readPrefs, setPrefs, today, zoneInput, zoneOf, zoneTime } = await import("../src/team/prefs.js");
const { findZones, offsetWords, sameZone, zoneItems, zoneWords } = await import("../src/team/zones.js");
const { ENTRIES } = await import("../src/team/settings/searchIndex.js");
const { cleanedAddress, readArrival, workspaceOf } = await import("../src/team/git/setup.js");
const { inOrder, placeAt } = await import("../src/team/chat/quick.js");
const { templateSteps } = await import("../src/team/processes/draft.js");

const team = srcFiles().filter((one) => /^team\/.*\.tsx?$/.test(one));
const text = new Map(team.map((one) => [one, stripComments(srcFile(one))]));

process.stdout.write("\nthe team page: the keys\n");
{
  const press = (key: string, more: object = {}): string | null => pressOf({ key, ...more });
  check("a press is spelled as the table spells it", [press("k", { metaKey: true }), press("k", { ctrlKey: true }), press("D", { shiftKey: true }), press("?", { shiftKey: true }), press("ArrowLeft"), press("Shift", { shiftKey: true })], ["mod+k", "mod+k", "shift+d", "?", "arrowleft", null]);
  check("another layout presses the same keys", [press("ы", { code: "KeyS" }), press("Л", { code: "KeyK", metaKey: true, shiftKey: true }), press(".", { code: "Slash", ctrlKey: true }), taskKeyOf({ key: "ф", code: "KeyA" })], ["s", "mod+shift+k", "mod+/", "assignee"]);
  check("a Latin layout presses what it types", press("s", { code: "Semicolon" }), "s");
  check("nothing is pressed while a word is composed", [press("s", { isComposing: true }), press("Enter", { keyCode: 229 })], [null, null]);
  const groups = [...new Set(ACTIONS.map((one) => one.group))];
  const twice = groups.flatMap((group) => {
    const here = ACTIONS.filter((one) => one.group === group || one.also === group || one.group === "Anywhere").map((one) => one.keys);
    return here.filter((keys, at) => here.indexOf(keys) !== at).map((keys) => `${group}: ${keys}`);
  });
  check("no key does two things in one place", twice, []);
  check("no key begins another's two steps", ACTIONS.filter((one) => ACTIONS.some((other) => other.keys.startsWith(`${one.keys} `))).map((one) => one.keys), []);
  check("each is drawn as this computer writes it", [capsOf("mod+shift+k", true), capsOf("mod+k", false), capsOf("g i", true), capsOf("shift+l", true)], [[["⌘", "⇧", "K"]], [["Ctrl", "K"]], [["G"], ["I"]], [["⇧", "L"]]]);
  check("only a chord is heard while typing", ACTIONS.filter((one) => chorded(one.id)).every((one) => one.keys.startsWith("mod+")), true);
  check("the table is what answers", [matches("copyLink", { key: "L", shiftKey: true }), matches("copyLink", { key: "l" }), keysOf("find")], [true, false, "mod+f"]);
  const letters = [...text].filter(([file]) => file !== "team/shortcuts.ts").filter(([, words]) => /\bkey\s*===\s*"[a-z/.?[\]]"/i.test(words)).map(([file]) => file);
  check("no page hears a letter of its own beside the table", letters, []);
}

process.stdout.write("\nthe team page: a person's own zone and choices\n");
{
  check("what is stored may be anything", [readPrefs(null), readPrefs("[1]"), readPrefs("{"), readPrefs('{"timeZone":"Mars/Base","reply":"later","foldLong":"no"}')].map((one) => JSON.stringify(one) === JSON.stringify(DEFAULT_PREFS)), [true, true, true, true]);
  check("a press on a task leads where it was chosen, and Shift the other way", [opensAs(DEFAULT_PREFS, false), opensAs(DEFAULT_PREFS, true), opensAs({ ...DEFAULT_PREFS, openTask: "side" }, false), opensAs({ ...DEFAULT_PREFS, openTask: "side" }, true)], ["full", "side", "side", "full"]);
  const late = Date.parse("2026-12-28T21:30:00Z");
  Object.defineProperty(globalThis, "localStorage", { value: window.localStorage, configurable: true });
  setPrefs({ timeZone: "Asia/Tokyo" });
  check("a day and an hour are the chosen zone's", [zoneOf(), today(late), zoneInput(late), new Date(zoneTime("2026-12-29T06:30")).toISOString()], ["Asia/Tokyo", "2026-12-29", "2026-12-29T06:30", "2026-12-28T21:30:00.000Z"]);
  setPrefs({ timeZone: "America/New_York" });
  const round = ["2026-03-08T01:59", "2026-03-08T03:00", "2026-11-01T00:30", "2026-11-01T03:00", "2027-01-01T00:00"];
  check("a time that was picked reads back as itself, over a change of the clocks too", round.map((one) => zoneInput(zoneTime(one))), round);
  setPrefs({ timeZone: null });
  storage.delete(PREFS_KEY);
  delete (globalThis as { localStorage?: Storage }).localStorage;
  const items = zoneItems("Asia/Tbilisi", "America/Managua", late);
  check("only the row that follows the browser stands first, no zone is pulled up", [items[0]?.value, items[0]?.label, items.findIndex((one) => one.value === "America/Managua") > 2, offsetWords("Asia/Kolkata", late)], ["", "Browser: Georgia, Tbilisi", true, "UTC+5:30"]);
  check("the zones stand by the alphabet of what is read", [items.slice(1, 4).map((one) => one.label), items.slice(1).every((one, at, all) => at === 0 || all[at - 1]!.label.localeCompare(one.label, "en", { sensitivity: "base" }) <= 0), items.at(-1)?.label], [["Afghanistan, Kabul", "Algeria, Algiers", "American Samoa, Pago Pago"], true, "Vietnam, Ho Chi Minh City"]);
  check("every row says the country, then the city", items.slice(1).filter((one) => !/^[^,]+, [^,]+$/.test(one.label)).map((one) => one.label).sort(), ["Cape Verde", "Guam", "Hong Kong", "Singapore", "UTC"]);
  check("any other is found by typing its name or its offset", [findZones("manag", "Asia/Tbilisi", null, late).map((one) => one.label), findZones("calcutta", "Asia/Tbilisi", null, late).map((one) => one.label), findZones("+5:45", "Asia/Tbilisi", null, late).map((one) => one.label)], [["Nicaragua, Managua"], ["India, Delhi"], ["Nepal, Kathmandu"]]);
  check("a country is found by its name", [findZones("germany", "Asia/Tbilisi", null, late)[0]?.label, findZones("usa", "Asia/Tbilisi", null, late).slice(0, 5).every((one) => one.label.startsWith("United States"))], ["Germany, Berlin", true]);
  check("two spellings are one zone", [sameZone("Europe/Kiev", "Europe/Kyiv"), zoneWords("Asia/Calcutta"), zoneWords("America/New_York")], [true, "Delhi", "New York"]);
  check("no zone stands in the list twice", items.length - new Set(items.map((one) => one.value)).size, 0);
  const clocks = [...text].flatMap(([file, words]) => [...words.matchAll(/\.toLocale(?:Date|Time)?String\(("[^"]*"|undefined)?[^;\n]*/g)].filter((one) => /year|month|day|hour|dateStyle|timeStyle|weekday/i.test(one[0]) && !one[0].includes("timeZone")).map(() => file));
  check("every clock on the page is told whose zone it shows", clocks, []);
  check("no page takes today from the computer's own clock", [...text].filter(([file, words]) => !file.startsWith("team/demo") && /new Date\(\)\.(get|toISO)/.test(words)).map(([file]) => file), []);
}

process.stdout.write("\nthe team page: what the search of the settings can find\n");
{
  const pages = [...text].filter(([file]) => /^team\/(settings|account|automation\/QuietSection|git\/GithubSwitches|usage\/Limits)/.test(file) && !/searchIndex|sections\.ts/.test(file));
  const titles = new Set(ENTRIES.map((one) => one.title));
  const drawn = pages.flatMap(([file, words]) => [...words.matchAll(/<FormRow label="([^"]+)"[^\n]*>\s*(?:\n\s*)?<(?:Switch|QuietPick|Select)\b/g)].map((one) => ({ file, label: one[1] as string })));
  check("each setting with a control in its row is found by its name", drawn.filter((one) => !titles.has(one.label) && !/^(From|To|Role|Ends after|Access|Workspace|Projects|Color|Kind|Type|Order|Admin|Runs as|Category|Who can use it|Starts agents)$/.test(one.label)).map((one) => `${one.file}: ${one.label}`), []);
}

process.stdout.write("\nthe team page: GitHub's App and the way back\n");
{
  const state = `${Buffer.from(JSON.stringify({ w: "w_1", u: "u", exp: 1 })).toString("base64url")}.mac`;
  check("the way back with an App is told from the way back with an installation", [readArrival("/team/git/app", `?code=c&state=${state}`), readArrival("/team/git/setup", `?code=c&installation_id=7&state=${state}`), readArrival("/team/git/app", "?code=c"), readArrival("/elsewhere", "?code=c")], [{ kind: "app", state, code: "c" }, { kind: "send", body: { state, code: "c", installationId: 7 } }, { kind: "bare" }, null]);
  check("nothing of GitHub's stays in the address", cleanedAddress(`?code=c&state=${state}&demo=1`), "/team.html?demo=1");
  check("the state says which workspace to open", [workspaceOf(state), workspaceOf("odd")], ["w_1", null]);
  const outside = [...text].filter(([, words]) => /\.submit\(\)/.test(words)).map(([file]) => file);
  check("only one place leaves for GitHub", outside, ["team/git/AppMaking.tsx"]);

  const { SetupReturn, setupWords, appWords } = await import("../src/team/git/setup.js");
  const { ApiError } = await import("../src/http.js");
  const [realTimeout, realNow] = [globalThis.setTimeout, Date.now];
  let clock = 1_000_000;
  Date.now = () => clock;
  globalThis.setTimeout = ((act: () => void, ms = 0) => ((clock += ms), queueMicrotask(act), 0)) as never;
  try {
    const away = [new TypeError("Failed to fetch"), new ApiError(502, "http_502", "HTTP 502"), new ApiError(503, "http_503", "HTTP 503")];
    const tries = async (kind: "send" | "app", answers: unknown[]): Promise<[string, number]> => {
      const back = SetupReturn.create(kind === "send" ? { kind, body: { state, code: "c" } } : { kind, state, code: "c" });
      let asked = 0;
      const post = async (): Promise<never> => {
        const next = answers[Math.min(asked++, answers.length - 1)];
        if (next instanceof Error) throw next;
        return next as never;
      };
      const said = await (kind === "send" ? back.send(post) : back.finish(post))!.then((one: unknown) => (one === null ? "stored already" : "answered"), (cause: unknown) => (kind === "send" ? setupWords(cause) : appWords(cause)));
      return [said, asked];
    };
    const exists = new ApiError(409, "github_app_exists", "x");
    check("a restarting server is asked again until it answers", await tries("send", [...away, { connected: {} }]), ["answered", 4]);
    check("a refusal of ours is final at once", (await tries("send", [new ApiError(502, "verification_failed", "x"), { connected: {} }]))[1], 1);
    check("an App stored by a lost answer is a success, one that was there before is not", [(await tries("app", [away[1], exists]))[0], (await tries("app", [exists]))[0]], ["stored already", "This server has a GitHub App already."]);
    const [words, asked] = await tries("send", [away[1]]);
    check("in the end it is said in words, with no number", [words, asked > 5 && asked < 20], ["The server did not answer.", true]);
  } finally {
    [globalThis.setTimeout, Date.now] = [realTimeout, realNow];
  }
}

process.stdout.write("\nthe team page: the App is the server's, an account a workspace's\n");
{
  const [code, server] = [text.get("team/git/Installations.tsx") ?? "", text.get("team/git/AppRow.tsx") ?? ""];
  check("the Code page says nothing of an App", [/\bApp\b/.test(code), /canSetUp|makeApp|MakeApp/.test(code)], [false, false]);
  check("an account of an App the server has not is not drawn", /const accounts = held\.configured \? held\.installations : \[\];/.test(code), true);
  const repos = text.get("team/git/RepoList.tsx") ?? "";
  const acts = (file: string): string[] => [...file.matchAll(/kind="act" label="([^"]+)"/g)].map((one) => one[1]!);
  check("each of the two subjects has one act, and neither the other's", [acts(repos), acts(code), /Connect GitHub|token/i.test(code.replace(/tokens?\b\s*[=:]/g, ""))], [["Add repositories"], ["Connect an account"], false]);
  check("setting one up stands in Server settings", [/Set up/.test(server), /server-settings", "github"|server-settings\/github/.test(server)], [true, true]);
  check("a search for GitHub does not lead to the Code page", ENTRIES.filter((one) => /GitHub/.test(one.title)).map((one) => one.section), ["server-settings"]);
}

process.stdout.write("\nthe team page: quick actions and processes\n");
{
  const row = (id: string, position: number, status = "active"): any => ({ id, position, status });
  const four = [row("c", 3), row("old", 0, "archived"), row("a", 1), row("b", 2)];
  const shown = inOrder(four);
  check("the archived stand after the rest", shown.map((one) => one.id), ["a", "b", "c", "old"]);
  const moved = (from: number, to: number): string => inOrder(shown.slice(0, 3).map((one, at) => (at === from ? { ...one, position: placeAt(shown.slice(0, 3), from, to) } : one))).map((one) => one.id).join("");
  check("one is put where it was dropped", [moved(0, 2), moved(2, 0), moved(0, 1), moved(1, 1)], ["bca", "cab", "bac", "abc"]);
  const testing = { key: "in_testing", name: "In testing", category: "started", color: "teal", parking: false, archived: false, position: 1 } as any;
  const names = (statuses: any[], makes: boolean): unknown => templateSteps("build", statuses, makes).map((one: any) => one.status || one.newStatus?.name);
  check("a template takes the status there is, makes one, or does without", [names([testing], false), names([], true), names([], false)], [["todo", "in_progress", "in_review", "in_testing", "done", "cancelled"], ["todo", "in_progress", "in_review", "In testing", "done", "cancelled"], ["todo", "in_progress", "in_review", "done", "cancelled"]]);
}

process.stdout.write("\nthe team page: Server settings on a server that has little set\n");
{
  const page = text.get("team/account/Settings.tsx") ?? "";
  const front = readFileSync(new URL("../../team/src/front.ts", import.meta.url), "utf8");
  check("the front lets the page reach people, settings and mail alone", front.includes("!/^\\/v1\\/admin\\/(users|settings|mail)(\\/|$)/"), true);
  check("so the page asks for no key it would be refused", [...text].filter(([, words]) => /provisioning/i.test(words)).map(([file]) => file), []);
  check("nothing is said in the server's own names", [/originText|from the environment/.test(page), /problems\.(map|filter)/.test(page) && !/is not set/.test(page)], [false, false]);
}
