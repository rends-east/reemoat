import { generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import { Tape, check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

/** Agents at work on GitHub as the App: whose key, for which repositories, and when it ends. */
export async function gitagent(_: World): Promise<void> {
  const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const WRITES = { metadata: "read", contents: "write", pull_requests: "write", checks: "read", statuses: "read", actions: "read" };
  const READS = { ...WRITES, contents: undefined, pull_requests: "read" };
  let app: Record<string, unknown> = WRITES;
  const given = new Map<number, Record<string, unknown>>([[100, WRITES], [200, WRITES], [300, READS]]);
  const minted: { id: number; body: any; token: string }[] = [];
  const revoked: string[] = [];
  let silent = false;
  let ahead = 0;
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk));
    request.on("end", () => {
      const path = new URL(request.url ?? "/", "http://x").pathname;
      const say = (status: number, body: unknown): void => void response.writeHead(status, { "content-type": "application/json" }).end(status === 204 ? undefined : JSON.stringify(body));
      const key = (request.headers.authorization ?? "").replace(/^\w+ /, "");
      const [, number = "", mint] = /^\/app\/installations\/(\d+)(\/access_tokens)?$/.exec(path) ?? [];
      const id = Number(number);
      if (silent && path !== "/installation/token") return say(503, {});
      if (path === "/app") return say(200, { id: 4242, slug: "acme-app", permissions: app, owner: { login: "Acme", type: "Organization" } });
      if (mint !== undefined) {
        const body = text === "" ? {} : JSON.parse(text);
        if (body.repositories?.includes("gone")) return say(422, { message: "There is at least one repository that does not exist or is not accessible" });
        const wanted = Object.entries((body.permissions ?? {}) as Record<string, string>);
        if (wanted.some(([name, level]) => level === "write" && given.get(id)?.[name] !== "write")) return say(422, { message: "The permissions requested are not granted to this installation." });
        const token = `ghs_${id}_${randomBytes(18).toString("hex")}`;
        minted.push({ id, body, token });
        return say(201, { token, expires_at: new Date(Date.now() + ahead + 3_600_000).toISOString(), permissions: body.permissions });
      }
      if (given.has(id)) return say(200, { id, html_url: `http://github/settings/installations/${id}`, permissions: given.get(id), account: { login: "x", type: "User" } });
      if (path === "/users/acme-app%5Bbot%5D" || path === "/users/acme-app[bot]") return say(200, { id: 555, login: "acme-app[bot]", type: "Bot" });
      if (path === "/installation/token" && request.method === "DELETE") return revoked.push(key), say(204, null);
      if (path === "/installation/repositories") return say(200, { total_count: 0, repositories: [] });
      if (/^\/repos\/[^/]+\/[^/]+\/pulls$/.test(path)) return say(200, []);
      return say(404, {});
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const hub = `http://127.0.0.1:${portOf(server)}`;
  const w = await world(
    { now: () => Date.now() + ahead, tickMs: 50, githubApiUrl: hub, githubWebUrl: hub, githubApp: { appId: "4242", slug: "acme-app", clientId: "Iv1.x", clientSecret: "cs-secret", privateKey: pem, webhookSecret: "hook-secret" } },
    randomBytes(32).toString("base64"),
  );
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    const [ann, bob] = [w.person("ann-ga"), w.person("bob-ga")] as [Person, Person];
    const mac = w.machine(ann, "mac");
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true, processes: true });
    await tape.wait((message) => message.type === "welcome");
    let asked = 0;
    const tell = (message: Record<string, unknown>): Promise<any> => {
      const id = `a${++asked}`;
      tape.send({ ...message, id });
      return tape.wait((answer) => answer.id === id);
    };
    const { w: ws, agent } = await w.desk(ann, mac);
    const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `/workspaces/${ws}${path}`, body);
    await api(ann, "PATCH", `/agents/${agent}`, { maxRuns: 9 });
    await w.call(bob, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
    const connect = (workspace: string, id: number, account: string): Promise<unknown> =>
      db.query("INSERT INTO git_installations (id, workspace_id, installation_id, account, account_type, avatar_url, created_at, connected_by) VALUES ($1, $2, $3, $4, 'User', '', 1, $5)", [`ghi_${id}${workspace.slice(-6)}`, workspace, id, account, ann.id]);
    await connect(ws, 100, "acme");
    await connect(ws, 200, "Beta");
    await api(ann, "PATCH", "", {
      repos: ["https://github.com/acme/Shop", "git@github.com:Beta/Api.git", "https://git.home.lan/x/y", "https://github.com/other/none"].map((url) => ({ url })),
    });
    const claim = async (body: Record<string, unknown> = {}): Promise<any> => {
      await api(ann, "POST", "/tasks", { title: "t", agentId: agent, ...body });
      const runs = (await until(async () => {
        const got = (await tell({ type: "claim", max: 20 })).runs as any[];
        return got.length > 0 ? got : null;
      })) as any[];
      await tell({ type: "run_started", run: runs[0].run, attempt: runs[0].attempt, session: `s_${runs[0].run}` });
      return runs[0];
    };
    const ask = async (run: any, key = run.token, workspace = ws): Promise<{ status: number; body: any }> => {
      const answer = await fetch(`${w.url}/team/v1/workspaces/${workspace}/runs/${run.run}/github`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: "{}" });
      return { status: answer.status, body: await answer.json().catch(() => null) };
    };
    const finish = (run: any): Promise<any> => tell({ type: "run_finished", run: run.run, attempt: run.attempt, outcome: "succeeded", text: "ok", error: null, handover: null });
    const named = (answer: { body: any }): string[] => (answer.body?.grants ?? []).flatMap((one: any) => one.repositories).map((one: string) => one.toLowerCase()).sort();

    const run = await claim();
    check("a run is told that GitHub is the App's", run.github, true);
    const first = await ask(run);
    check("and gets a key an account, for the listed repositories it sees", [first.status, named(first), first.body.grants?.length], [200, ["acme/shop", "beta/api"], 2]);
    const asks = minted.filter((one) => first.body.grants?.some((grant: any) => grant.token === one.token));
    check("each key opens those alone, to write code and pull requests", asks.map((one) => [one.id, one.body.repositories.map((name: string) => name.toLowerCase()), Object.entries(one.body.permissions).sort()]).sort(), [
      [100, ["shop"], [["contents", "write"], ["metadata", "read"], ["pull_requests", "write"]]],
      [200, ["api"], [["contents", "write"], ["metadata", "read"], ["pull_requests", "write"]]],
    ]);
    check("no key is ever asked for a whole account", minted.filter((one) => one.body.permissions?.contents === "write" && !(one.body.repositories?.length > 0)), []);
    check("it says when it ends and who the App is", [first.body.grants?.every((one: any) => one.expiresAt > Date.now() + 50 * 60_000), first.body.bot], [true, { name: "acme-app[bot]", email: "555+acme-app[bot]@users.noreply.github.com" }]);

    const other = await claim();
    const strange = (await w.call(ann, "POST", "/workspaces", { name: "elsewhere" })).body.id as string;
    const refused = [await ask(run, ann.key), await ask(run, bob.key), await ask(run, other.token), await ask(run, run.token, strange), await ask(run, "rt_nonsense")];
    check("only the run itself is answered", [refused.every((one) => one.status >= 400 && one.status < 500), JSON.stringify(refused).includes("ghs_")], [true, false]);

    const shown = (await api(ann, "POST", "/projects", { name: "own code" })).body.id as string;
    await api(ann, "POST", `/projects/${shown}/resources`, { type: "repo", url: "https://github.com/beta/api" });
    const narrow = await claim({ projectId: shown });
    check("a project with repositories of its own opens those alone", named(await ask(narrow)), ["beta/api"]);

    const theirs = (await api(bob, "POST", "/projects", { name: "bob's" })).body.id as string;
    await api(bob, "POST", `/projects/${theirs}/resources`, { type: "repo", url: "https://github.com/acme/secret" });
    await api(bob, "POST", `/projects/${theirs}/resources`, { type: "repo", url: "git@github.com:ACME/shop.git" });
    const reach = await ask(await claim({ projectId: theirs }));
    check("a member who names a repository for a project opens none that the staff did not list", [reach.status, named(reach), minted.some((one) => one.body.repositories?.includes("secret"))], [200, ["acme/shop"], false]);

    await api(ann, "PATCH", "", { repos: [{ url: "https://github.com/acme/Shop" }, { url: "https://github.com/acme/gone" }] });
    check("one that GitHub does not know spoils no other", named(await ask(run)), ["acme/shop"]);
    check("what is off the list is off the next key", named(await ask(narrow)), []);

    given.set(100, READS);
    ahead += 11_000;
    check("an account that has not allowed writing gives no key", [named(await ask(run)), (await ask(run)).status], [[], 200]);
    const waiting = (await api(ann, "GET", "/git/installations")).body;
    check("and says that it waits", [waiting.installations.find((one: any) => one.account === "acme")?.missingPermissions, waiting.agents?.as, waiting.agents?.bot, waiting.agents?.ready], [["contents", "pull_requests"], "app", "acme-app[bot]", true]);
    given.set(100, WRITES);

    app = READS;
    ahead += 61_000;
    const lacks = async (who: Person): Promise<unknown> => {
      const { agents, installations } = (await api(who, "GET", "/git/installations")).body;
      return [agents?.appLacks, agents?.permissionsUrl ?? null, installations.some((one: any) => one.missingPermissions !== undefined)];
    };
    check("an App that asks for reading only says so, and only an admin is shown where to change it", await lacks(bob), [["contents", "pull_requests"], null, false]);
    w.db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(ann.id);
    await sleep(100);
    check("on the page of the organisation it belongs to", await until(async () => ((await lacks(ann)) as unknown[])[1], 8_000), `${hub}/organizations/Acme/settings/apps/acme-app/permissions`);
    app = WRITES;
    ahead += 61_000;

    silent = true;
    const quiet = await ask(run);
    check("GitHub silent is said, in no words of its own", code(quiet), [502, "git_unavailable"]);
    silent = false;

    check("a member does not choose who works", code(await api(bob, "PATCH", "", { github: { agentsAs: "machine" } })), [403, "forbidden"]);
    check("nor may it be a third", (await api(ann, "PATCH", "", { github: { agentsAs: "me" } })).status, 400);
    const live = minted.filter((one) => one.body.permissions?.contents === "write").map((one) => one.token);
    await api(ann, "PATCH", "", { github: { agentsAs: "machine" } });
    check("by the machine's git no key is given", [(await ask(run)).status < 300 ? named(await ask(run)) : "refused", (await claim()).github ?? null], [[], null]);
    check("and those that were out are ended", await until(() => live.every((one) => revoked.includes(one)), 5_000), true);
    await api(ann, "PATCH", "", { github: { agentsAs: "app" } });

    const last = await claim();
    const end = (await ask(last)).body.grants[0].token as string;
    await finish(last);
    check("a run's end ends its key", await until(() => revoked.includes(end), 5_000), true);
    check("and it gets no other", (await ask(last)).status >= 400, true);

    const many = await claim();
    const answers: number[] = [];
    for (let n = 0; n < 13; n += 1) answers.push((await ask(many)).status);
    check("a run asks a dozen times an hour at most", [answers.slice(0, 12).every((one) => one === 200), answers[12]], [true, 429]);

    const kept: unknown[] = [];
    for (const { tablename } of (await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows) kept.push((await db.query(`SELECT * FROM "${tablename}"`)).rows);
    const written = JSON.stringify(kept) + w.warnings.join("\n");
    check("no key is written down anywhere", minted.filter((one) => written.includes(one.token)).length, 0);
    tape.close();
  } finally {
    await db.end();
    await w.close();
    server.closeAllConnections();
    server.close();
  }
}
