import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { createControlPlaneApp } from "../packages/control-plane/src/app.js";
import { mintRecoveryCodes, recoveryLeft, secondFactorOn } from "../packages/control-plane/src/factors.js";
import { newApiKey, newId } from "../packages/control-plane/src/keys.js";
import { hashPassword } from "../packages/control-plane/src/password.js";
import { mintSession, resolveSession } from "../packages/control-plane/src/sessions.js";
import { writeSetting } from "../packages/control-plane/src/settings.js";
import { applyControlPlaneSchema, openControlStore } from "../packages/control-plane/src/store.js";
import { totpCode, totpStep } from "../packages/control-plane/src/totp.js";
import { Identity } from "../packages/team/src/identity.js";
import { requireKeyMay, within } from "../packages/team/src/keyscope.js";
import { Refusal } from "../packages/team/src/refusal.js";

const PASSWORD = "a long enough password here";
const DAY = 24 * 60 * 60 * 1000;
const TEAM_KEY = "team-key-of-the-check";

export async function keyScope(ctx: { issuer: string; check: (name: string, got: unknown, want: unknown) => void }): Promise<void> {
  const { issuer, check } = ctx;
  process.stdout.write("\nkeys with an end, a scope and a workspace; letters and the way back in\n");

  const db = new DatabaseSync(":memory:");
  applyControlPlaneSchema(db);
  let offset = 0;
  const clock = (): number => Date.now() + offset;
  const letters: { to: string; subject: string; text: string }[] = [];
  let mailThrows = false;
  const mail = {
    enqueue: (one: { to: string; subject: string; text: string }) => {
      if (mailThrows) throw new Error("the outbox is broken");
      letters.push(one);
      return "mo_1";
    },
  };
  const app = createControlPlaneApp({ db, issuer, tokenTtlSeconds: 300, teamKey: TEAM_KEY, secretKey: "k".repeat(40), now: clock, mail: mail as never });
  const hash = await hashPassword(PASSWORD, "authenticated");
  const account = (name: string, admin = false, email: string | null = null): { id: string; token: string } => {
    const id = newId("u");
    db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, ?, ?)").run(id, name, admin ? 1 : 0, Date.now());
    db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(id, hash, Date.now());
    if (email !== null) db.prepare("INSERT INTO user_emails (user_id, email, email_folded, verified_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, email, email, Date.now(), Date.now());
    return { id, token: mintSession(db, id, { ip: null, userAgent: null }, null).token };
  };
  const ask = async (method: string, path: string, token: string, body?: unknown): Promise<{ status: number; code: string; body: Record<string, any> }> => {
    const response = await app.request(path, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { "content-type": "application/json" }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    const read = (await response.json()) as Record<string, any>;
    return { status: response.status, code: read["error"]?.code ?? "ok", body: read };
  };
  const said = (one: { status: number; code: string }): [number, string] => [one.status, one.code];

  const kim = account("kim", false, "kim@example.com");
  const make = (more: object, token = kim.token): ReturnType<typeof ask> => ask("POST", "/v1/me/keys", token, { currentPassword: PASSWORD, ...more });
  const listed = async (): Promise<Record<string, any>[]> => (await ask("GET", "/v1/me/keys", kim.token)).body["keys"];

  const refused = [];
  for (const more of [{}, { name: "  " }, { name: "x".repeat(65) }, { name: "a", days: 3651 }, { name: "a", days: -1 }, { name: "a", scopes: ["admin"] }, { name: "a", workspaceId: "../x" }]) refused.push(said(await make(more)));
  check("a name is required, and an end, a scope or a workspace out of bounds is refused", refused, Array.from({ length: 7 }, () => [400, "bad_request"]));

  const whole = String((await make({ name: " laptop " })).body["apiKey"]);
  const reader = String((await make({ name: "reader", scopes: ["mcp:read"], days: 30 })).body["apiKey"]);
  const bound = String((await make({ name: "bound", workspaceId: "ws_one" })).body["apiKey"]);
  const rows = await listed();
  check("the listing says name, scope, workspace and end", rows.map((one) => [one["name"], one["scopes"], one["workspaceId"], one["expiresAt"] === null, one["expired"]]), [
    ["laptop", ["full"], null, true, false],
    ["reader", ["mcp:read"], null, false, false],
    ["bound", ["full"], "ws_one", true, false],
  ]);
  const old = newApiKey();
  db.prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(newId("ak"), kim.id, old.prefix, old.hash, Date.now());
  const before = (await listed()).find((one) => one["prefix"] === old.prefix);
  check("a key from before shows its prefix and opens everything", [before?.["name"], before?.["scopes"], before?.["expiresAt"]], [old.prefix, ["full"], null]);

  check("a tools key opens nothing of identity's", [said(await ask("GET", "/v1/me", reader)), said(await ask("GET", "/v1/me/keys", reader)), said(await make({ name: "x" }, reader))], Array.from({ length: 3 }, () => [403, "key_scope"]));
  check("a bound key says who it is and no more", [said(await ask("GET", "/v1/me", bound)), said(await ask("GET", "/v1/machines", bound)), said(await make({ name: "x" }, bound))], [[200, "ok"], [403, "key_workspace"], [403, "key_workspace"]]);
  check("either may ask what it is held to", (await ask("GET", "/v1/me/credential", reader)).body["key"]["scopes"], ["mcp:read"]);

  const server = await new Promise<ReturnType<typeof serve>>((resolve) => {
    const started = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, () => resolve(started));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const identity = Identity.create(url, async () => {}, 10_000, TEAM_KEY, clock);
  const why = async (work: Promise<unknown>): Promise<unknown> => work.then(() => "ok", (error: unknown) => (error instanceof Refusal ? [error.status, error.code] : String(error)));
  const held = (await identity.person(reader)).key;
  check("the team server is told the scope with the person", held?.scopes, ["mcp:read"]);

  const pool = { query: async (_sql: string, [id, slug]: string[]) => ({ rowCount: id === "ws_one" && slug === "one" ? 1 : 0 }) } as never;
  const may = (path: string, key: typeof held): Promise<unknown> => why(requireKeyMay(pool, "GET", path, key));
  const narrow = (await identity.person(bound)).key;
  check("on the team server a tools key has no route", await may("/team/v1/workspaces", held), [403, "key_scope"]);
  check(
    "a bound key has its workspace by id or address, and the two narrowed listings",
    await Promise.all(["/team/v1/workspaces/ws_one/tasks", "/team/v1/workspaces/one", "/team/v1/workspaces", "/team/v1/inbox/summary"].map((path) => may(path, narrow))),
    ["ok", "ok", "ok", "ok"],
  );
  check(
    "and no other workspace, machine or connection",
    await Promise.all(["/team/v1/workspaces/ws_two/tasks", "/team/v1/workspaces/two", "/team/v1/machines/m/kept", "/team/v1/connections"].map((path) => may(path, narrow))),
    Array.from({ length: 4 }, () => [403, "key_workspace"]),
  );
  check("its listings hold that one alone", within(narrow, [{ id: "ws_one" }, { id: "ws_two" }]), [{ id: "ws_one" }]);

  offset = 31 * DAY;
  check("an ended key is refused though its answer is held", await why(identity.person(reader)), [401, "api_key_expired"]);
  check("and at identity", said(await ask("GET", "/v1/me/credential", reader)), [401, "api_key_expired"]);
  const ended = (await listed()).find((one) => one["name"] === "reader");
  check("it stays listed, ended, and can be revoked", [ended?.["expired"], said(await ask("DELETE", `/v1/me/keys/${String(ended?.["id"])}`, kim.token))], [true, [200, "ok"]]);
  offset = 0;

  check("the team server drops a deleted workspace's keys", [await identity.forgetKeys("ws_one"), (await listed()).some((one) => one["name"] === "bound"), (await ask("GET", "/v1/me", whole)).status], [true, false, 200]);

  // ---- letters
  const proof = { kind: "password", password: PASSWORD };
  const sent = (): string[] => letters.splice(0).map((one) => one.subject.replace(/ on [^ ]+$/, ""));
  const enrol = async (who: { token: string }): Promise<{ secret: string; codes: string[] }> => {
    const secret = String((await ask("POST", "/v1/me/two-factor/totp", who.token, { proof })).body["secret"]);
    const done = await ask("POST", "/v1/me/two-factor/totp/confirm", who.token, { code: totpCode(secret, totpStep(clock())) });
    return { secret, codes: done.body["recoveryCodes"] as string[] };
  };
  writeSetting(db, "mail.public_url", "https://team.example", null);
  const unmailed = account("nomail");
  await enrol(unmailed);
  check("without an address, or mail configured, nothing is sent and the change stands", [sent(), (await ask("GET", "/v1/me/security", unmailed.token)).body["twoFactor"]["on"]], [[], true]);
  for (const [name, value] of [["smtp.host", "mail.example"], ["mail.from", "team@example.com"], ["smtp.auth", "none"]] as const) writeSetting(db, name, value, null);
  const { codes } = await enrol(kim);
  check("turning the second step on writes one letter", sent(), ["Two-step sign-in was turned on, with an authenticator app"]);
  const renewed = await ask("POST", "/v1/me/two-factor/recovery-codes", kim.token, { proof: { kind: "recovery", code: codes[0] } });
  const letter = letters[1];
  check("a used recovery code and new ones each write one", sent(), ["A recovery code was used", "New recovery codes were made; the old ones no longer work"]);
  check("it says when in UTC and what to do, with no code in it", [/\d{4}-\d\d-\d\d \d\d:\d\d UTC/.test(letter?.text ?? ""), /If this was not you/.test(letter?.text ?? ""), letter?.text.includes(String(renewed.body["recoveryCodes"][0]))], [true, true, false]);
  mailThrows = true;
  const off = await ask("POST", "/v1/me/two-factor/disable", kim.token, { proof: { kind: "recovery", code: renewed.body["recoveryCodes"][0] } });
  check("a mail that fails does not fail the change", said(off), [200, "ok"]);
  mailThrows = false;

  // ---- cpctl two-factor-off
  const boss = account("boss", true);
  const admin = newApiKey();
  db.prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(newId("ak"), boss.id, admin.prefix, admin.hash, Date.now());
  await enrol(kim);
  sent();
  const cpctl = (who: string): Promise<[number, string]> =>
    new Promise((resolve) => {
      execFile(process.execPath, ["--import", "tsx", "packages/control-plane/scripts/cpctl.ts", "two-factor-off", who], { env: { ...process.env, REEMOAT_CP_URL: url, REEMOAT_CP_KEY: admin.key } }, (error, stdout, stderr) =>
        resolve([typeof error?.code === "number" ? error.code : 0, stdout + stderr]),
      );
    });
  const first = await cpctl("kim@example.com");
  check("cpctl turns it off by address and writes the letter", [first[0], /is off/.test(first[1]), (await ask("GET", "/v1/me", kim.token)).status, sent().length], [0, true, 401, 1]);
  const again = await cpctl("kim");
  check("twice is the same, and says so", [again[0], /already off/.test(again[1])], [0, true]);
  check("an unknown account is exit 1", (await cpctl("nobody-at-all"))[0], 1);
  await enrol(boss);
  const own = await cpctl("boss");
  check("cpctl refuses your own account, naming the host's command", [own[0], own[1].includes("cp:two-factor-off")], [1, true]);

  // ---- the command on the server's own host, against a database the server holds open
  const dir = mkdtempSync(join(tmpdir(), "two-factor-off-"));
  const path = join(dir, "control-plane.db");
  const running = openControlStore({ path });
  const sole = newId("u");
  running.db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, 'Sole', 1, ?)").run(sole, Date.now());
  running.db.prepare("INSERT INTO user_totp (user_id, sealed, last_step, created_at) VALUES (?, 'x', 0, ?)").run(sole, Date.now());
  mintRecoveryCodes(running.db, sole);
  const session = mintSession(running.db, sole, { ip: null, userAgent: null }, null).token;
  const host = (who: string): Promise<[number, string]> =>
    new Promise((resolve) => {
      execFile(process.execPath, ["--import", "tsx", "packages/control-plane/scripts/twofactoroff.ts", who], { env: { ...process.env, REEMOAT_CP_DB: path } }, (error, stdout, stderr) =>
        resolve([typeof error?.code === "number" ? error.code : 0, stdout + stderr]),
      );
    });
  const done = await host("sole");
  check("on the host a sole admin's second step goes off, with the audit line", [done[0], done[1].includes(`admin host turned off the second factor of ${sole}`), secondFactorOn(running.db, sole), recoveryLeft(running.db, sole)], [0, true, false, 0]);
  check("and their sessions stay", resolveSession(running.db, session).ok, true);
  const twice = await host("Sole");
  check("twice says it was off already", [twice[0], twice[1].includes("already off"), twice[1].includes("admin host")], [0, true, false]);
  check("an unknown account on the host is exit 1", (await host("nobody-at-all"))[0], 1);
  running.close();
  rmSync(dir, { recursive: true, force: true });

  server.close();
  (server as import("node:http").Server).closeAllConnections();
}
