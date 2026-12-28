import { createHmac, createPrivateKey, sign, timingSafeEqual, type KeyObject } from "node:crypto";
import type pg from "pg";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter } from "./feed.js";
import { ask, fields, GitFailure, items, word, type Fields } from "./gitapi.js";
import { coverage, coveredBy, gitChanged, type Covered, type Git } from "./gitconnections.js";
import { settingsOf } from "./gitrepos.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { need, requireSight } from "./sight.js";

/** The operator's GitHub App: its own sign-in, its installations, and the proof that a person manages one. */

const STATE_MS = 15 * 60_000;
const PROOF_MS = 10 * 60_000;
const SPARE_MS = 5 * 60_000;
const VERIFY_MS = 15_000;
const MISSING_WAIT_MS = 2_000;
const PERMISSIONS_KEPT_MS = 10_000;
const ABOUT_KEPT_MS = 60_000;
const PAGES = 20;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const NEEDED = ["metadata", "pull_requests", "checks", "statuses"];
/** What an agent's key is asked for to write. */
const WRITES = ["contents", "pull_requests"];

export interface AppSettings {
  appId?: string | null;
  slug?: string | null;
  clientId?: string | null;
  clientSecret?: string | null;
  privateKey?: string | null;
  webhookSecret?: string | null;
}

interface Held {
  token: Promise<string>;
  until: number;
}

interface Missing {
  missingPermissions?: string[];
  permissionsUrl?: string;
}

interface Permitted {
  permissions: Fields;
  url: string;
}

interface About {
  permissions: Fields;
  owner: string;
  organization: boolean;
}

/** What the App itself does not ask to write; an installation can allow no more than it asks. */
export const appLacks = (about: About | null): string[] => (about === null ? [] : WRITES.filter((name) => about.permissions[name] !== "write"));

export function permissionsPage(git: Git, about: About | null): string | undefined {
  if (about === null || appLacks(about).length === 0 || (about.organization && about.owner === "")) return undefined;
  const at = about.organization ? `/organizations/${encodeURIComponent(about.owner)}` : "";
  return `${git.webUrl}${at}/settings/apps/${encodeURIComponent(git.app.slug)}/permissions`;
}

interface Signed {
  w: string;
  u: string;
  exp: number;
  i?: number;
  again?: boolean;
  choices?: Choice[];
}

interface Choice {
  installationId: number;
  account: string;
  accountType: string;
  avatarUrl: string;
}

interface Armed {
  settings: AppSettings;
  key: KeyObject | null;
}

const parsed = (settings: AppSettings): Armed => {
  const pem = settings.privateKey?.trim();
  return { settings, key: pem ? createPrivateKey(pem.includes("\n") ? pem : pem.replace(/\\n/g, "\n")) : null };
};

const whole = ({ settings: { appId, slug, clientId, clientSecret, webhookSecret }, key }: Armed): boolean =>
  !!appId && key !== null && !!slug && !!clientId && !!clientSecret && !!webhookSecret;

export class GitApp {
  private armed: Armed;
  private readonly tokens = new Map<number, Held>();
  private readonly permitted = new Map<number, { at: number; said: Permitted }>();
  private said: { at: number; about: About } | null = null;
  private bot: { slug: string; id: number } | null = null;

  private constructor(private readonly variables: Armed) {
    this.armed = variables;
  }

  /** A key that does not parse stops the start. */
  static create(settings: AppSettings | undefined): GitApp {
    try {
      return new GitApp(parsed(settings ?? {}));
    } catch {
      throw new Error("REEMOAT_TEAM_GITHUB_APP_PRIVATE_KEY is not a private key in PEM");
    }
  }

  /** The App made from the page, which counts unless the variables are whole; throws for a key that does not parse. */
  adopt(stored: AppSettings | null): void {
    this.armed = stored === null || whole(this.variables) ? this.variables : parsed(stored);
    this.tokens.clear();
    this.permitted.clear();
    this.said = null;
  }

  get fromSettings(): boolean {
    return whole(this.variables);
  }

  get slug(): string {
    return this.armed.settings.slug ?? "";
  }

  get browses(): boolean {
    return !!this.armed.settings.appId && this.armed.key !== null;
  }

  get connects(): boolean {
    return whole(this.armed);
  }

  get webhookSecret(): string | null {
    return this.armed.settings.webhookSecret || null;
  }

  jwt(now: number): string {
    const { key, settings } = this.armed;
    if (key === null || !settings.appId) throw new GitFailure("unauthorized");
    const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
    const seconds = Math.floor(now / 1_000);
    const said = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: seconds - 60, exp: seconds + 540, iss: settings.appId })}`;
    return `${said}.${sign("sha256", Buffer.from(said), key).toString("base64url")}`;
  }

  /** One token an installation, asked for once however many wait for it. */
  token(git: Git, installationId: number, ms?: number): Promise<string> {
    const now = git.feed.now();
    const held = this.tokens.get(installationId);
    if (held !== undefined && held.until > now) return held.token;
    const next: Held = { until: Number.POSITIVE_INFINITY, token: Promise.resolve("") };
    next.token = (async () => {
      const answer = fields((await ask(git.apiUrl, `/app/installations/${installationId}/access_tokens`, this.jwt(now), { method: "POST", ...(ms === undefined ? {} : { ms }) })).body);
      const token = typeof answer["token"] === "string" ? answer["token"] : "";
      const expires = Date.parse(String(answer["expires_at"] ?? ""));
      if (!/^[\x21-\x7e]+$/.test(token) || Number.isNaN(expires)) throw new GitFailure("bad_answer", 201);
      next.until = expires - SPARE_MS;
      return token;
    })();
    this.tokens.set(installationId, next);
    next.token.catch(() => {
      if (this.tokens.get(installationId) === next) this.tokens.delete(installationId);
    });
    return next.token;
  }

  /** Forgets a token that was refused; one already renewed stays. */
  async forget(installationId: number, refused?: string): Promise<void> {
    const held = this.tokens.get(installationId);
    if (held === undefined) return;
    if (refused !== undefined && (await held.token.catch(() => "")) !== refused) return;
    if (this.tokens.get(installationId) === held) this.tokens.delete(installationId);
  }

  private mac(kind: string, payload: string): string {
    return createHmac("sha256", this.armed.settings.webhookSecret ?? "").update(`reemoat-git-${kind}\n${payload}`).digest("base64url");
  }

  seal(kind: "state" | "proof", value: Signed): string {
    const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${payload}.${this.mac(kind, payload)}`;
  }

  open(kind: "state" | "proof", text: unknown, now: number): Signed | null {
    if (typeof text !== "string" || text.length > 20_000 || !this.armed.settings.webhookSecret) return null;
    const [payload = "", mac = ""] = text.split(".");
    const [given, wanted] = [Buffer.from(mac), Buffer.from(this.mac(kind, payload))];
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Signed;
    return value.exp > now ? value : null;
  }

  stateFor(now: number, workspaceId: string, userId: string, more: { i?: number; again?: boolean } = {}): string {
    return this.seal("state", { w: workspaceId, u: userId, exp: now + STATE_MS, ...more });
  }

  installUrl(web: string, state: string): string {
    return `${web}/apps/${encodeURIComponent(this.armed.settings.slug ?? "")}/installations/new?state=${encodeURIComponent(state)}`;
  }

  authorizeUrl(web: string, state: string): string {
    return `${web}/login/oauth/authorize?client_id=${encodeURIComponent(this.armed.settings.clientId ?? "")}&state=${encodeURIComponent(state)}`;
  }

  async userToken(git: Git, code: string, ms: number): Promise<string> {
    const body = { client_id: this.armed.settings.clientId, client_secret: this.armed.settings.clientSecret, code };
    const token = fields((await ask(git.webUrl, "/login/oauth/access_token", null, { method: "POST", body, ms })).body)["access_token"];
    if (typeof token !== "string" || !/^[\x21-\x7e]+$/.test(token)) throw new GitFailure("unauthorized");
    return token;
  }

  async revoke(git: Git, token: string): Promise<void> {
    const basic = `Basic ${Buffer.from(`${this.armed.settings.clientId}:${this.armed.settings.clientSecret}`).toString("base64")}`;
    await ask(git.apiUrl, `/applications/${encodeURIComponent(this.armed.settings.clientId ?? "")}/token`, null, { method: "DELETE", body: { access_token: token }, authorization: basic }).catch(() => {
      git.onWarning("git: a person's sign-in could not be revoked");
    });
  }

  /** What an installation allows now; waits two seconds at most. */
  async permissions(git: Git, installationId: number): Promise<Permitted> {
    const now = git.feed.now();
    const kept = this.permitted.get(installationId);
    if (kept !== undefined && kept.at > now - PERMISSIONS_KEPT_MS) return kept.said;
    const read = fields((await ask(git.apiUrl, `/app/installations/${installationId}`, this.jwt(now), { ms: MISSING_WAIT_MS })).body);
    const said: Permitted = { permissions: fields(read["permissions"]), url: word(read["html_url"]) };
    this.permitted.set(installationId, { at: now, said });
    return said;
  }

  /** Says nothing where GitHub does not. */
  async missing(git: Git, installationId: number, writes: string[] = []): Promise<Missing> {
    try {
      const { permissions, url } = await this.permissions(git, installationId);
      const lacking = [...new Set([...writes.filter((name) => permissions[name] !== "write"), ...NEEDED.filter((name) => permissions[name] !== "read" && permissions[name] !== "write")])];
      return lacking.length === 0 ? {} : { missingPermissions: lacking, ...(/^https?:\/\//.test(url) ? { permissionsUrl: url } : {}) };
    } catch (error) {
      if (!(error instanceof GitFailure)) throw error;
      return {};
    }
  }

  /** The App's own permissions and owner; null where GitHub does not say in two seconds. */
  async about(git: Git): Promise<About | null> {
    const now = git.feed.now();
    if (this.said !== null && this.said.at > now - ABOUT_KEPT_MS) return this.said.about;
    try {
      const read = fields((await ask(git.apiUrl, "/app", this.jwt(now), { ms: MISSING_WAIT_MS })).body);
      const owner = fields(read["owner"]);
      const about: About = { permissions: fields(read["permissions"]), owner: word(owner["login"], 200), organization: owner["type"] === "Organization" };
      this.said = { at: now, about };
      return about;
    } catch (error) {
      if (!(error instanceof GitFailure)) throw error;
      return null;
    }
  }

  /** The number of the App's bot account, which its commit address is made of. */
  async botId(git: Git, token: string | null): Promise<number | null> {
    const slug = this.slug;
    if (this.bot?.slug === slug) return this.bot.id;
    try {
      const id = numberOf(fields((await ask(git.apiUrl, `/users/${encodeURIComponent(`${slug}[bot]`)}`, token, { ms: MISSING_WAIT_MS })).body)["id"]);
      if (id !== null) this.bot = { slug, id };
      return id;
    } catch (error) {
      if (!(error instanceof GitFailure)) throw error;
      return null;
    }
  }
}

const numberOf = (value: unknown): number | null => {
  const read = typeof value === "number" ? value : typeof value === "string" && /^\d{1,15}$/.test(value) ? Number(value) : Number.NaN;
  return Number.isSafeInteger(read) && read > 0 ? read : null;
};

export function accountOf(value: unknown): { account: string; accountType: string; avatarUrl: string } {
  const account = fields(value);
  const avatar = word(account["avatar_url"]);
  return {
    account: word(account["login"], 200) || "unknown",
    accountType: account["type"] === "Organization" ? "Organization" : "User",
    avatarUrl: /^https?:\/\//.test(avatar) ? avatar : "",
  };
}

const installationView = (git: Git, row: pg.QueryResultRow, staff: boolean, covered: Covered[]): Record<string, unknown> => ({
  id: row.id,
  ...(staff
    ? {
        installationId: Number(row.installation_id),
        settingsUrl: `${git.webUrl}${row.account_type === "Organization" ? `/organizations/${encodeURIComponent(row.account)}` : ""}/settings/installations/${row.installation_id}`,
        lastPolledAt: row.last_polled_at === null ? null : Number(row.last_polled_at),
        problem: row.problem,
      }
    : {}),
  repositories: coveredBy(covered, row.id),
  account: row.account,
  accountType: row.account_type,
  avatarUrl: row.avatar_url,
  createdAt: Number(row.created_at),
  connectedBy: row.connected_by_member,
});

const INSTALLATIONS =
  "SELECT i.*, (SELECT m.user_id FROM members m WHERE m.workspace_id = i.workspace_id AND m.user_id = i.connected_by) AS connected_by_member FROM git_installations i WHERE i.workspace_id = $1";

const heldRow = async (db: pg.PoolClient | pg.Pool, workspaceId: string, installationId: number | null = null): Promise<pg.QueryResultRow | undefined> =>
  (await db.query(`${INSTALLATIONS} AND ($2::bigint IS NULL OR i.installation_id = $2) ORDER BY i.created_at, i.id LIMIT 1`, [workspaceId, installationId])).rows[0];

export async function startConnect(git: Git, workspaceId: string, userId: string, mode: unknown): Promise<{ configured: boolean; url: string | null }> {
  const held = await transaction(
    git.pool,
    async (db) => {
      need(await requireSight(db, workspaceId, userId), "owner", "admin");
      return (await heldRow(db, workspaceId)) !== undefined;
    },
    reading,
  );
  if (mode !== undefined && mode !== null && mode !== "install" && mode !== "existing") throw badRequest('mode is "install" or "existing"');
  if (!git.app.connects) return { configured: false, url: null };
  const state = git.app.stateFor(git.feed.now(), workspaceId, userId);
  const authorize = mode === "existing" || (mode !== "install" && !held);
  return { configured: true, url: authorize ? git.app.authorizeUrl(git.webUrl, state) : git.app.installUrl(git.webUrl, state) };
}

async function bindIn(git: Git, workspaceId: string, userId: string, choice: Choice): Promise<{ connected: Record<string, unknown> }> {
  return git.feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    const added = await unit.db.query(
      "INSERT INTO git_installations (id, workspace_id, installation_id, account, account_type, avatar_url, created_at, connected_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING",
      [newId("ghi"), workspaceId, choice.installationId, clean(choice.account), choice.accountType, choice.avatarUrl, unit.now(), userId],
    );
    if (added.rowCount !== 0) {
      await unit.db.query("DELETE FROM git_rechecks WHERE installation_id = $1", [choice.installationId]);
      await gitChanged(unit, workspaceId);
      unit.due();
    }
    return { connected: installationView(git, (await heldRow(unit.db, workspaceId, choice.installationId)) as pg.QueryResultRow, true, await coverage(unit.db, git, workspaceId)) };
  });
}

const connected = async (git: Git, workspaceId: string, row: pg.QueryResultRow): Promise<Record<string, unknown>> =>
  installationView(git, row, true, await transaction(git.pool, (db) => coverage(db, git, workspaceId), reading));

/** Time left of the fifteen seconds a proof of ownership has. */
const within = (deadline: number): number => {
  const left = deadline - Date.now();
  if (left <= 0) throw new GitFailure("unreachable");
  return left;
};

/** Every page of a list GitHub wraps in an object; null where there is more than is read. */
async function listed(git: Git, path: string, key: string, token: string, deadline: number): Promise<Fields[] | null> {
  const all: Fields[] = [];
  for (let page = 1; page <= PAGES; page += 1) {
    const body = fields((await ask(git.apiUrl, `${path}?per_page=100&page=${page}`, token, { ms: within(deadline) })).body);
    const read = items(body[key]);
    all.push(...read);
    if (read.length < 100) return all;
    if (Number(body["total_count"]) <= all.length) return all;
  }
  return null;
}

/** A person's own installation is theirs; an organisation's needs them admin of all it sees, and all it sees to be what they see. */
async function manages(git: Git, token: string, user: Fields, installation: Fields, deadline: number): Promise<boolean> {
  const id = numberOf(installation["id"]);
  const account = fields(installation["account"]);
  if (id === null || (installation["suspended_at"] !== undefined && installation["suspended_at"] !== null)) return false;
  if (account["type"] !== "Organization") return numberOf(account["id"]) !== null && account["id"] === user["id"];
  const theirs = await listed(git, `/user/installations/${id}/repositories`, "repositories", token, deadline);
  if (theirs === null || theirs.length === 0 || !theirs.every((repo) => fields(repo["permissions"])["admin"] === true)) return false;
  const all = await listed(git, "/installation/repositories", "repositories", await git.app.token(git, id, within(deadline)), deadline);
  if (all === null) return false;
  const seen = new Set(theirs.map((repo) => repo["id"]));
  const whole = new Set(all.map((repo) => repo["id"]));
  return seen.size === whole.size && [...whole].every((repo) => seen.has(repo));
}

/** The installations the person behind this code manages: only the one asked about, else all of them. */
async function managed(git: Git, code: string, only: number | null): Promise<Choice[]> {
  const deadline = Date.now() + VERIFY_MS;
  try {
    const token = await git.app.userToken(git, code, within(deadline));
    try {
      const user = fields((await ask(git.apiUrl, "/user", token, { ms: within(deadline) })).body);
      if (numberOf(user["id"]) === null) throw new GitFailure("bad_answer", 200);
      const theirs = await listed(git, "/user/installations", "installations", token, deadline);
      if (theirs === null) throw new GitFailure("bad_answer", 200);
      const found: Choice[] = [];
      for (const one of theirs) {
        const id = numberOf(one["id"]);
        if (id === null || (only !== null && id !== only)) continue;
        if (await manages(git, token, user, one, deadline)) found.push({ installationId: id, ...accountOf(one["account"]) });
      }
      return found;
    } finally {
      await git.app.revoke(git, token);
    }
  } catch (error) {
    if (!(error instanceof GitFailure)) throw error;
    throw new Refusal(502, "verification_failed", "GitHub could not be asked who manages that installation");
  }
}

const notConfigured = (): Refusal => new Refusal(403, "github_not_configured", "this server has no GitHub App");

/** The page GitHub returns to sends what it was given; nothing of it counts until the signed-in person is the one the state names. */
export async function finishSetup(git: Git, userId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!git.app.connects) throw notConfigured();
  const now = git.feed.now();
  const state = git.app.open("state", body["state"], now);
  if (state === null || state.u !== userId) throw new Refusal(400, "invalid_state", "that link is not yours or is out of date");
  const workspaceId = state.w;
  const asked = body["installationId"] ?? state.i ?? null;
  const only = asked === null ? null : numberOf(asked);
  if (asked !== null && only === null) throw new Refusal(400, "bad_installation_id", "installationId is a number");
  const held = await transaction(
    git.pool,
    async (db) => {
      need(await requireSight(db, workspaceId, userId), "owner", "admin");
      return only === null ? undefined : heldRow(db, workspaceId, only);
    },
    reading,
  );
  if (held !== undefined) return { connected: await connected(git, workspaceId, held) };
  const code = body["code"];
  if (typeof code !== "string" || !/^[\x21-\x7e]{1,400}$/.test(code)) {
    if (state.again === true) throw new Refusal(400, "missing_authorization", "GitHub did not say who you are");
    const next = git.app.stateFor(now, workspaceId, userId, { again: true, ...(only === null ? {} : { i: only }) });
    return { authorizeUrl: git.app.authorizeUrl(git.webUrl, next) };
  }
  const found = await managed(git, code, only);
  if (only !== null) {
    if (found[0] === undefined) throw new Refusal(403, "installation_not_authorized", "you do not manage that installation");
    return bindIn(git, workspaceId, userId, found[0]);
  }
  const have = new Set((await git.pool.query("SELECT installation_id FROM git_installations WHERE workspace_id = $1", [workspaceId])).rows.map((row) => Number(row.installation_id)));
  const left = found.filter((one) => !have.has(one.installationId));
  if (left.length === 0) {
    const first = await heldRow(git.pool, workspaceId);
    return first === undefined ? { installUrl: git.app.installUrl(git.webUrl, git.app.stateFor(now, workspaceId, userId)) } : { connected: await connected(git, workspaceId, first) };
  }
  if (left.length === 1) return bindIn(git, workspaceId, userId, left[0] as Choice);
  const proof = git.app.seal("proof", { w: workspaceId, u: userId, exp: git.feed.now() + PROOF_MS, choices: left.slice(0, 50) });
  return { choices: left.slice(0, 50), proof };
}

export async function bindChoice(git: Git, userId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!git.app.connects) throw notConfigured();
  const proof = git.app.open("proof", body["proof"], git.feed.now());
  if (proof === null || proof.u !== userId) throw new Refusal(400, "invalid_state", "that choice is not yours or is out of date");
  const id = numberOf(body["installationId"]);
  if (id === null) throw new Refusal(400, "bad_installation_id", "installationId is a number");
  const choice = proof.choices?.find((one) => one.installationId === id);
  if (choice === undefined) throw new Refusal(403, "installation_not_authorized", "you do not manage that installation");
  return bindIn(git, proof.w, userId, choice);
}

export async function listInstallations(git: Git, workspaceId: string, actor: Actor, admin = false): Promise<Record<string, unknown>> {
  const { rows, staff, covered, as } = await transaction(
    git.pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      need(sight, "owner", "admin", "member");
      const staff = actor.run === null && (sight.role === "owner" || sight.role === "admin");
      const as: "app" | "machine" = (await settingsOf(db, workspaceId)).github.agentsAs ?? "app";
      return { rows: (await db.query(`${INSTALLATIONS} ORDER BY i.created_at, i.id`, [workspaceId])).rows, staff, covered: await coverage(db, git, workspaceId), as };
    },
    reading,
  );
  const configured = git.app.browses && git.app.slug !== "";
  const about = configured ? await git.app.about(git) : null;
  const lacks = appLacks(about);
  const writes = as === "app" && about !== null ? WRITES.filter((name) => !lacks.includes(name)) : [];
  const installations = await Promise.all(
    rows.map(async (row) => ({ ...installationView(git, row, staff, covered), ...(staff && git.app.browses ? await git.app.missing(git, Number(row.installation_id), writes) : {}) })),
  );
  // Where GitHub says nothing of an installation it is not ready.
  const writing = (row: pg.QueryResultRow): Promise<boolean> =>
    git.app.permissions(git, Number(row.installation_id)).then(
      ({ permissions }) => WRITES.every((name) => permissions[name] === "write"),
      () => false,
    );
  const ready = as === "app" && about !== null && lacks.length === 0 && (await Promise.all(rows.map(writing))).includes(true);
  const page = admin ? permissionsPage(git, about) : undefined;
  const agents = { as, bot: `${git.app.slug}[bot]`, ready, appLacks: lacks, ...(page === undefined ? {} : { permissionsUrl: page }) };
  return { installations, ...(configured ? { agents } : {}), configured: git.app.connects, browse: git.app.browses, canManage: staff };
}

/** One page of what an installation sees now; nothing is stored. */
export async function installationRepos(git: Git, workspaceId: string, userId: string, id: string, page: string | undefined, perPage: string | undefined): Promise<Record<string, unknown>> {
  const row = await transaction(
    git.pool,
    async (db) => {
      need(await requireSight(db, workspaceId, userId), "owner", "admin");
      return (await db.query("SELECT * FROM git_installations WHERE id = $1 AND workspace_id = $2", [id, workspaceId])).rows[0];
    },
    reading,
  );
  const count = (value: string | undefined, otherwise: number, max: number): number => {
    const read = value === undefined ? otherwise : numberOf(value);
    if (read === null || read > max) throw badRequest("page and perPage are whole numbers, perPage at most 100");
    return read;
  };
  const [at, size] = [count(page, 1, 100_000), count(perPage, 100, 100)];
  if (!git.app.browses) throw new Refusal(403, "github_browse_not_configured", "this server cannot list an installation's repositories");
  if (row === undefined) throw notFound();
  const installationId = Number(row.installation_id);
  let body: Fields;
  try {
    const token = await git.app.token(git, installationId);
    const read = (key: string) => ask(git.apiUrl, `/installation/repositories?per_page=${size}&page=${at}`, key);
    body = fields(
      (
        await read(token).catch(async (error: unknown) => {
          if (!(error instanceof GitFailure) || error.reason !== "unauthorized") throw error;
          await git.app.forget(installationId, token);
          return read(await git.app.token(git, installationId));
        })
      ).body,
    );
  } catch (error) {
    if (!(error instanceof GitFailure)) throw error;
    throw new Refusal(502, "unreachable", `GitHub could not be asked: ${error.message}`);
  }
  const repositories = items(body["repositories"]).map((repo) => ({
    fullName: word(repo["full_name"]),
    htmlUrl: word(repo["html_url"]),
    cloneUrl: word(repo["clone_url"]),
    sshUrl: word(repo["ssh_url"]),
    description: word(repo["description"]),
    private: repo["private"] === true,
    archived: repo["archived"] === true,
    defaultBranch: word(repo["default_branch"]),
  }));
  const total = Number(body["total_count"]) || repositories.length;
  return { repositories, repositorySelection: body["repository_selection"] === "all" ? "all" : "selected", total, nextPage: at * size < total ? at + 1 : null };
}

/** This workspace only; the pull requests and links it brought stay. */
export async function removeInstallation(git: Git, workspaceId: string, userId: string, id: string): Promise<void> {
  await git.feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    const gone = await unit.db.query("DELETE FROM git_installations WHERE id = $1 AND workspace_id = $2", [id, workspaceId]);
    if (gone.rowCount !== 0) await gitChanged(unit, workspaceId);
  });
}
