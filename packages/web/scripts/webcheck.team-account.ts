import { check, storage } from "./webcheck.env.js";
import { closure, srcFile, stripComments } from "./webcheck.source.js";

const { endsSession, sessionName, sessionPlace, findPeople, personActs, personBadge, mailPatch, KEY_ENDS, keyScopes, keyOpens } = await import("../src/team/account/words.js");
const { appearance, chooseAppearance, followSystem } = await import("../src/team/account/appearance.js");
const { demoAccount } = await import("../src/team/demoAccount.js");
const { parseRoute, href, nameAddresses } = await import("../src/team/route.js");
const { ApiError } = await import("../src/http.js");

process.stdout.write("\nthe team page: your account and this server\n");
{
  nameAddresses(null);
  check("both pages have an address under settings", [href.account, href.server].map((one) => [parseRoute(one).section, parseRoute(one).page]), [["settings", "profile"], ["settings", "people"]]);

  const app = stripComments(srcFile("team/settings/SettingsPage.tsx"));
  check("neither page is in the first bundle", /^import .*account\/(AccountPage|ServerPage)/m.test(app + stripComments(srcFile("team/App.tsx"))), false);
  const asked = stripComments(srcFile("team/settings/lazy.ts"));
  check("both are asked for on demand", ["AccountPage", "ServerPage"].map((one) => asked.includes(`chunk(() => import("../account/${one}")`)), [true, true]);
  const own = [...closure("team/account/AccountPage.tsx", true), ...closure("team/account/ServerPage.tsx", true)].filter((file) => file.startsWith("team/account/"));
  check("nothing of the old store is pulled in", own.filter((file) => /from "(\.\.\/)+(store|router)(\.js)?"/.test(srcFile(file))), []);

  const menu = stripComments(srcFile("team/shell/Switcher.tsx"));
  check("the menu leads to the profile and the keys, and not to this server", [menu.includes('href.setting("profile")'), menu.includes('href.setting("shortcuts")'), menu.includes("This server")], [true, true, false]);
}

process.stdout.write("\nthe team page: a refusal that ends the sign-in, and one that does not\n");
{
  const ends = (status: number, code: string): boolean => endsSession(new ApiError(status, code, "x"));
  check("a session ended elsewhere, expired or switched off goes to the form", [ends(401, "invalid_session"), ends(401, "session_expired"), ends(403, "user_disabled")], [true, true, true]);
  check("a wrong password, the last admin and a lost connection do not", [ends(401, "invalid_password"), ends(409, "last_admin"), endsSession(new TypeError("net"))], [false, false, false]);
}

process.stdout.write("\nthe team page: sessions and people in words\n");
{
  const row = { id: "s", createdAt: 0, expiresAt: 0, lastSeenAt: 0, current: false };
  check("a named device is called by its name", sessionName({ ...row, deviceName: "Pocket", userAgent: "Firefox" }), "Pocket");
  check("an address never learned is no place", [sessionPlace({ ...row, ip: "unknown" }), sessionPlace(row), sessionPlace({ ...row, ip: "10.0.0.1" })], [null, null, "10.0.0.1"]);

  const api = demoAccount();
  const users = await api.users();
  const of = (name: string) => users.find((one) => one.name === name)!;
  const self = users[0]!.id;
  check("found by name or address, whatever the case", [findPeople(users, " MIR ").map((one) => one.name), findPeople(users, "tom@").map((one) => one.name), findPeople(users, "").length], [["Mira"], ["Tom"], users.length]);
  check("your own row offers no way to lock yourself out", personActs(of(users[0]!.name), self, true), ["limit", "reset"]);
  check("somebody invited is invited again, not reset", personActs(of("Tom"), self, true), ["limit", "invite", "disable", "delete"]);
  check("without mail nothing is mailed", personActs(of("Mira"), self, false), ["limit", "disable", "delete"]);
  check("somebody switched off is switched on", personActs(of("Ana"), self, true), ["limit", "enable", "delete"]);
  check("one badge, the account's state before admin", [personBadge(of("Ana"), true), personBadge(users[0]!, true), personBadge(of("Mira"), true)], ["off", "admin", null]);

  const patch = mailPatch({ host: " mail.x ", port: "", security: "starttls", username: "", from: "a@x", publicUrl: "" }, "");
  check("an emptied mail field is cleared, an untouched password kept", patch, { set: { "smtp.host": "mail.x", "smtp.security": "starttls", "mail.from": "a@x" }, clear: ["smtp.port", "smtp.username", "mail.public_url"] });
  check("a typed password is sent", mailPatch({ host: "", port: "", security: "starttls", username: "", from: "", publicUrl: "" }, "p").set["smtp.password"], "p");
}

const RIGHT = { kind: "password", password: "right" } as const;

process.stdout.write("\nthe team page: the demo's identity\n");
{
  const api = demoAccount();
  const refused = await api.revokeOtherSessions({ kind: "password", password: "wrong" }).then(() => null, (cause: unknown) => endsSession(cause));
  check("a wrong password ends nothing and signs nobody out", [refused, (await api.sessions()).length], [false, 3]);
  check("all others go and this one stays", [await api.revokeOtherSessions(RIGHT), (await api.sessions()).map((one) => one.current)], [2, [true]]);
  const made = await api.mintKey(RIGHT, { name: "ci", days: 90, scopes: ["mcp:read"], workspaceId: null });
  check("a new key's secret is answered once and only its prefix is listed", [made.apiKey.startsWith("rk_"), JSON.stringify(await api.keys()).includes(made.apiKey)], [true, false]);
  check("the mail password is never read back", (await api.settings()).settings.find((one) => one.key === "smtp.password")?.value, null);
}

process.stdout.write("\nthe team page: ways in, on the demo's identity\n");
{
  const api = demoAccount();
  check("somebody with a second step can have it turned off", personActs((await api.users()).find((one) => one.name === "Kai")!, "u_me", false), ["limit", "twoFactorOff", "disable", "delete"]);
  await api.totpBegin(RIGHT);
  const wrong = await api.totpConfirm("12").then(() => null, (cause: unknown) => endsSession(cause));
  check("a wrong code signs nobody out and turns nothing on", [wrong, (await api.security()).twoFactor.on], [false, false]);
  const first = await api.totpConfirm("123456");
  check("from then on the password proves nothing", await api.mintKey(RIGHT, { name: "ci", days: 90, scopes: ["full"], workspaceId: null }).then(() => "made", (cause: { code?: string }) => cause.code), "proof_required");
  const proof = { kind: "totp", code: "123456" } as const;
  const second = await api.addPasskey(proof, "Laptop");
  check("recovery codes come with the first factor alone", [first.recoveryCodes?.length, second.recoveryCodes], [10, undefined]);
  await api.disableSecondFactor(proof);
  const off = await api.security();
  check("turning it off takes the passkeys too", [off.twoFactor.on, off.passkeys.list.length], [false, 0]);

  const { takeGoogleReturn, googleReturn } = await import("../src/googleReturn.js");
  const moved: string[] = [];
  takeGoogleReturn({ hash: "#google=abc&to=%23%2Fsettings%2Faccount", pathname: "/", search: "" }, { replaceState: (_data, _unused, url) => void moved.push(url) });
  check("a code from Google leaves the address at once and is taken once", [moved, googleReturn("signin")?.value, googleReturn("signin")], [["/#/settings/account"], "abc", null]);
  takeGoogleReturn({ hash: "#google_error=signup_prohibited&to=https%3A%2F%2Felsewhere", pathname: "/", search: "" }, { replaceState: (_data, _unused, url) => void moved.push(url) });
  check("and it never leads anywhere but this page", [moved.at(-1), googleReturn("signin"), googleReturn("error")?.value], ["/#/", null, "signup_prohibited"]);
}

process.stdout.write("\nthe team page: appearance\n");
{
  const host = globalThis as unknown as { window: Record<string, unknown>; document: Record<string, unknown> };
  const held = { ...host.document };
  const listeners: (() => void)[] = [];
  let dark = true;
  host.window["matchMedia"] = () => ({ get matches() { return dark; }, addEventListener: (_: string, heard: () => void) => listeners.push(heard), removeEventListener: () => {} });
  Object.assign(host.document, { body: {}, visibilityState: "hidden", querySelector: () => null });
  const real = { style: globalThis.getComputedStyle, frame: globalThis.requestAnimationFrame };
  Object.assign(globalThis, { getComputedStyle: () => ({ getPropertyValue: () => "", backgroundColor: "" }), requestAnimationFrame: () => 0 });
  const before = new Map(storage);

  chooseAppearance("system");
  check("as the system takes what the system shows, where the first paint reads it", [appearance(), storage.get("reemoat.theme")], ["system", "dark"]);
  followSystem();
  dark = false;
  for (const heard of listeners) heard();
  check("and follows it when it changes", storage.get("reemoat.theme"), "light");
  chooseAppearance("dark");
  for (const heard of listeners) heard();
  check("a choice of one stops following", [appearance(), storage.get("reemoat.theme")], ["dark", "dark"]);

  chooseAppearance("light");
  storage.clear();
  for (const [key, value] of before) storage.set(key, value);
  delete host.window["matchMedia"];
  for (const key of Object.keys(host.document)) if (!(key in held)) delete host.document[key];
  Object.assign(globalThis, { getComputedStyle: real.style, requestAnimationFrame: real.frame });
}

process.stdout.write("\nthe team page: a key's end, scope and workspace\n");
{
  check("an end is offered as 30, 90, 365 days or never", Object.keys(KEY_ENDS).sort(), ["0", "30", "365", "90"].sort());
  check("each scope is sent as identity takes it", (["full", "read", "write"] as const).map((one) => keyScopes(one)), [["full"], ["mcp:read"], ["mcp:write"]]);
  check("and read back in words", [["full"], ["mcp:read"], ["mcp:read", "mcp:write"]].map(keyOpens), ["Everything", "Tools: read", "Tools: read and write"]);
  const api = demoAccount();
  await api.mintKey(RIGHT, { name: "ci", days: 30, scopes: ["mcp:read"], workspaceId: "ws_1" });
  const made = (await api.keys()).find((one) => one.name === "ci");
  check("a listed key carries what it was made with", [made?.scopes, made?.workspaceId, made?.expired, typeof made?.expiresAt], [["mcp:read"], "ws_1", false, "number"]);

  const page = stripComments(srcFile("team/account/AccountPage.tsx"));
  check("ninety days is chosen when the form opens", page.includes('useState<keyof typeof KEY_ENDS>("90")'), true);
  check("an ended key says so in the danger colour", /key\.expired && <Text [^>]*tone="danger"[^>]*>Ended/.test(page), true);
  check("a key held to a workspace is made through the team server", /`\/workspaces\/\$\{[^}]+\}\/keys`/.test(srcFile("team/account/api.ts")), true);
}
