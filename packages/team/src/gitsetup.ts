import { createPrivateKey, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type pg from "pg";
import { lockWorkspaces } from "./feed.js";
import { ask, fields, GitFailure, word, type Fields } from "./gitapi.js";
import { appLacks, permissionsPage, type AppSettings, type GitApp } from "./gitapp.js";
import { gitChanged, type Git } from "./gitconnections.js";
import { isPublic } from "./outside.js";
import { nameOf } from "./people.js";
import { notFound, Refusal } from "./refusal.js";
import type { Vault } from "./secrets.js";

/** The server's GitHub App made from the page, by GitHub's manifest flow. */

const STATE_MS = 15 * 60_000;
const NAME_MAX = 34;
const LOCAL = /(^|\.)(localhost|test|local|internal|lan|home\.arpa)$/;

/** The page GitHub returns to with the App it made. */
export const APP_PATH = "/team/git/app";

const unkept = (column: string): [string, string, "github_app"] => ["server", column, "github_app"];

const held = async (db: pg.Pool | pg.PoolClient): Promise<pg.QueryResultRow | undefined> => (await db.query("SELECT * FROM github_app")).rows[0];

/** Null where a stored secret cannot be opened or the key does not parse. */
function settingsOf(vault: Vault, row: pg.QueryResultRow): AppSettings | null {
  try {
    const open = (column: string): string => String(vault.open(...unkept(column), row[column]));
    return { appId: String(row.app_id), slug: row.slug, clientId: row.client_id, clientSecret: open("client_secret"), privateKey: open("private_key"), webhookSecret: open("webhook_secret") };
  } catch {
    return null;
  }
}

/** Takes up the stored App; one that cannot be used is a warning, never a server that does not start. */
export async function adoptStored(pool: pg.Pool, vault: Vault, app: GitApp, onWarning: (message: string) => void): Promise<void> {
  const row = await held(pool);
  if (row === undefined || app.fromSettings) return app.adopt(null);
  const settings = settingsOf(vault, row);
  try {
    if (settings !== null) return app.adopt(settings);
  } catch {
    // Said below.
  }
  app.adopt(null);
  onWarning("git: the stored GitHub App cannot be opened, so it is not configured");
}

const canMake = (git: Git, publicUrl: string | null): boolean => git.vault.keyed && publicUrl !== null;

const there = async (git: Git): Promise<boolean> => git.app.fromSettings || (await held(git.pool)) !== undefined;

const exists = (): Refusal => new Refusal(409, "github_app_exists", "this server has a GitHub App already");

/** Whether GitHub could send a delivery there. */
function reachable(address: URL): boolean {
  const host = address.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (address.protocol !== "https:") return false;
  return isIP(host) === 0 ? host.includes(".") && !LOCAL.test(host) : isPublic(host);
}

/** Exactly what gitsync.ts reads and githooks.ts takes; GitHub takes no events from an App with no hook. */
function manifestOf(publicUrl: string): Record<string, unknown> {
  const address = new URL(publicUrl);
  const setup = `${publicUrl}/team/git/setup`;
  return {
    name: `Reemoat ${address.hostname}`.slice(0, NAME_MAX),
    url: publicUrl,
    redirect_url: `${publicUrl}${APP_PATH}`,
    callback_urls: [setup],
    setup_url: setup,
    request_oauth_on_install: true,
    setup_on_update: false,
    public: true,
    default_permissions: { metadata: "read", contents: "write", pull_requests: "write", checks: "read", statuses: "read", actions: "read" },
    ...(reachable(address)
      ? { hook_attributes: { url: `${publicUrl}/team/v1/git/github`, active: true }, default_events: ["pull_request", "check_suite", "check_run", "workflow_run", "status"] }
      : {}),
  };
}

const sign = (git: Git, payload: string): string => git.vault.sign("github-app-state", payload);

function openState(git: Git, text: unknown): { u: string } | null {
  if (typeof text !== "string" || text.length > 2_000 || !git.vault.keyed) return null;
  const [payload = "", mac = ""] = text.split(".");
  const [given, wanted] = [Buffer.from(mac), Buffer.from(sign(git, payload))];
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u: string; exp: number };
  return value.exp > git.feed.now() ? value : null;
}

export async function startApp(git: Git, publicUrl: string | null, userId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!git.vault.keyed) throw new Refusal(403, "git_not_configured", "this server has no key to keep an app's secrets under");
  if (publicUrl === null) throw new Refusal(409, "public_url_missing", "this server does not know its own address: set REEMOAT_TEAM_PUBLIC_URL");
  if (await there(git)) throw exists();
  const { organization } = body;
  if (organization !== undefined && organization !== null && (typeof organization !== "string" || !/^[A-Za-z0-9-]{1,39}$/.test(organization))) {
    throw new Refusal(400, "bad_organization", "that is not the name of an organisation");
  }
  const payload = Buffer.from(JSON.stringify({ u: userId, exp: git.feed.now() + STATE_MS })).toString("base64url");
  const at = typeof organization === "string" ? `/organizations/${organization}` : "";
  return { url: `${git.webUrl}${at}/settings/apps/new?state=${encodeURIComponent(`${payload}.${sign(git, payload)}`)}`, manifest: JSON.stringify(manifestOf(publicUrl)) };
}

async function converted(git: Git, code: string): Promise<Fields> {
  try {
    return fields((await ask(git.apiUrl, `/app-manifests/${code}/conversions`, null, { method: "POST" })).body);
  } catch (error) {
    if (!(error instanceof GitFailure)) throw error;
    if (error.status === 404) throw new Refusal(400, "code_expired", "GitHub's code is used up or out of date: start again");
    if (error.status === 422) throw new Refusal(400, "code_refused", "GitHub did not take that code: start again");
    throw new Refusal(502, "unreachable", `GitHub could not be asked: ${error.message}`);
  }
}

const secretOf = (value: unknown): string => (typeof value === "string" && value.length > 0 && value.length <= 10_000 ? value : "");

export async function finishApp(git: Git, userId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const state = openState(git, body["state"]);
  if (state === null || state.u !== userId) throw new Refusal(400, "invalid_state", "that link is not yours or is out of date");
  const code = body["code"];
  if (typeof code !== "string" || !/^[\w-]{1,200}$/.test(code)) throw new Refusal(400, "bad_code", "code is the one GitHub sent back");
  if (await there(git)) throw exists();
  const made = await converted(git, code);
  const id = made["id"];
  const slug = word(made["slug"], 100);
  const [clientId, clientSecret, pem] = [secretOf(made["client_id"]), secretOf(made["client_secret"]), secretOf(made["pem"])];
  const unusable = (): Refusal => new Refusal(502, "bad_answer", "GitHub's answer is not an App");
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || !/^[\w-]+$/.test(slug) || !clientId || !clientSecret || !pem) throw unusable();
  const url = word(made["html_url"]);
  const app = { name: word(made["name"], 200) || slug, slug, url: /^https?:\/\//.test(url) ? url : `${git.webUrl}/apps/${slug}`, owner: word(fields(made["owner"])["login"], 200) };
  // GitHub gives none where there is no hook; ours signs the state and the proof all the same.
  const hookSecret = secretOf(made["webhook_secret"]) || randomBytes(32).toString("base64url");
  const seal = (column: string, value: string): string => git.vault.seal(...unkept(column), value);
  try {
    createPrivateKey(pem);
  } catch {
    throw unusable();
  }
  const stored = await git.pool.query(
    "INSERT INTO github_app (app_id, slug, name, owner, url, client_id, client_secret, private_key, webhook_secret, made_by, made_at) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT DO NOTHING",
    [id, slug, app.name, app.owner, app.url, clientId, seal("client_secret", clientSecret), seal("private_key", pem), seal("webhook_secret", hookSecret), userId, git.feed.now()],
  );
  if (stored.rowCount === 0) throw exists();
  await adoptStored(git.pool, git.vault, git.app, git.onWarning);
  return { app };
}

export async function readApp(git: Git, publicUrl: string | null): Promise<Record<string, unknown>> {
  const can = canMake(git, publicUrl);
  const writing = async (): Promise<{ appLacks: string[]; permissionsUrl?: string }> => {
    const about = git.app.browses && git.app.slug !== "" ? await git.app.about(git) : null;
    const page = permissionsPage(git, about);
    return { appLacks: appLacks(about), ...(page === undefined ? {} : { permissionsUrl: page }) };
  };
  if (git.app.fromSettings) {
    const slug = git.app.slug;
    return { app: { name: slug, slug, url: `${git.webUrl}/apps/${encodeURIComponent(slug)}`, owner: null, madeBy: null, madeAt: null, from: "settings" }, canMake: can, ...(await writing()) };
  }
  const row = await held(git.pool);
  if (row === undefined) return { app: null, canMake: can };
  return {
    app: {
      name: row.name,
      slug: row.slug,
      url: row.url,
      owner: row.owner,
      madeBy: (await nameOf(git.pool, row.made_by)) || null,
      madeAt: Number(row.made_at),
      from: "page",
      ...(settingsOf(git.vault, row) === null ? { problem: "secret_unreadable" } : {}),
    },
    canMake: can,
    ...(await writing()),
  };
}

/** The installations of it go with it; pull requests and links stay. */
export async function removeApp(git: Git): Promise<void> {
  if (git.app.fromSettings) throw new Refusal(409, "github_app_from_settings", "this GitHub App is set by the server's variables");
  await git.feed.write(async (unit) => {
    const holding = await unit.db.query("SELECT DISTINCT workspace_id FROM git_installations");
    await lockWorkspaces(unit.db, holding.rows.map((row) => row.workspace_id as string));
    if ((await unit.db.query("DELETE FROM github_app")).rowCount === 0) throw notFound();
    const gone = await unit.db.query("DELETE FROM git_installations RETURNING workspace_id");
    await unit.db.query("DELETE FROM git_rechecks");
    for (const workspaceId of new Set(gone.rows.map((row) => row.workspace_id as string))) await gitChanged(unit, workspaceId);
  });
  git.app.adopt(null);
}
