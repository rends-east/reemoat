import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { check, portOf, until, world, type Person, type World } from "./teamcheck.world.js";

const MINUTE = 60_000;
const [GL, GT] = ["glpat-CLOCKSECRET1", "TEACLOCKSECRET2"];
const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];

interface Pull {
  number: number;
  title: string;
  state: "open" | "closed";
  merged: boolean;
  updated: number;
  sha: string;
}

/** A Gitea and a GitLab that send nothing: what a workspace lists is read by the clock through the account that sees it. */
export async function gitclock(_: World): Promise<void> {
  const pulls: Pull[] = [];
  const checks = new Map<string, string>();
  const asked: string[] = [];
  // A home server's clock an hour behind ours.
  const behind = 60 * MINUTE;
  let labTask = "NONE-0";
  let labAt = Date.now() - behind;
  let ahead = 0;
  let [refused, gone] = [false, false];
  const listen = async (answer: (url: URL, key: string) => [number, unknown]): Promise<{ url: string; port: number; close: () => void }> => {
    const server: Server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://x");
      const [status, body] = answer(url, request.headers.authorization ?? String(request.headers["private-token"] ?? ""));
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { url: `http://127.0.0.1:${portOf(server)}`, port: portOf(server), close: () => (server.closeAllConnections(), void server.close()) };
  };
  const iso = (at: number): string => new Date(at).toISOString();
  const repo = (name: string, more: Record<string, unknown> = {}): unknown => ({ full_name: name, html_url: `http://called.elsewhere/${name}`, clone_url: `http://called.elsewhere/${name}.git`, ssh_url: `git@called.elsewhere:${name}.git`, description: "", private: true, archived: false, default_branch: "main", ...more });
  const tea = await listen((url, key) => {
    asked.push(`${url.pathname}${url.search}`);
    if (refused || key !== `token ${GT}`) return [401, {}];
    const path = url.pathname.replace("/api/v1", "");
    if (path === "/user") return [200, { login: "lake", id: 1 }];
    if (path === "/user/repos") return [200, Number(url.searchParams.get("page") ?? 1) === 1 ? [repo("Lake/Shop"), repo("lake/site", { archived: true })] : []];
    if (gone) return [404, {}];
    const shown = (one: Pull): unknown => ({ number: one.number, title: one.title, body: "", state: one.state, merged: one.merged, merged_at: one.merged ? iso(one.updated) : null, html_url: `${tea.url}/Lake/Shop/pulls/${one.number}`, created_at: iso(one.updated), updated_at: iso(one.updated), closed_at: null, user: { login: "dev" }, head: { ref: "b", sha: one.sha, repo: { full_name: "Lake/Shop" } }, base: { ref: "main", repo: { full_name: "Lake/Shop" } } });
    if (/^\/repos\/lake\/shop\/pulls$/i.test(path)) return [200, Number(url.searchParams.get("page") ?? 1) === 1 ? [...pulls].sort((a, b) => b.updated - a.updated).map(shown) : []];
    const alone = /^\/repos\/lake\/shop\/pulls\/(\d+)$/i.exec(path);
    const one = pulls.find((each) => each.number === Number(alone?.[1]));
    if (one !== undefined) return [200, shown(one)];
    const of = /^\/repos\/lake\/shop\/commits\/(\w+)\/status$/i.exec(path);
    if (of !== null) return [200, { state: checks.get(of[1]!) ?? "", statuses: checks.has(of[1]!) ? [{ context: "ci", status: checks.get(of[1]!), updated_at: iso(Date.now()), created_at: iso(Date.now()) }] : null }];
    return [404, {}];
  });
  const lab = await listen((url, key) => {
    if (key !== GL) return [401, {}];
    const path = url.pathname.replace("/api/v4", "");
    if (path === "/user") return [200, { username: "lab-bot" }];
    if (path === "/projects") return [200, Number(url.searchParams.get("page") ?? 1) === 1 ? [{ path_with_namespace: "grp/sub/app", web_url: "http://called.elsewhere/grp/sub/app", http_url_to_repo: "http://called.elsewhere/grp/sub/app.git", ssh_url_to_repo: "git@called.elsewhere:grp/sub/app.git", description: null, visibility: "private", archived: false, default_branch: "main" }] : []];
    if (path.startsWith("/projects/grp%2Fsub%2Fapp/merge_requests/5/pipelines")) return [200, [{ id: 9, sha: "e".repeat(40), status: "success", updated_at: iso(Date.now()) }]];
    if (path.startsWith("/projects/grp%2Fsub%2Fapp/merge_requests/5/")) return [200, []];
    const at = iso(labAt);
    const merge = { iid: 5, title: `${labTask} in GitLab`, description: null, state: "opened", draft: false, source_branch: "b", sha: "e".repeat(40), author: { username: "dev" }, web_url: `${lab.url}/grp/sub/app/-/merge_requests/5`, created_at: at, updated_at: at, merged_at: null, closed_at: null, source_project_id: 1, target_project_id: 1 };
    if (path === "/projects/grp%2Fsub%2Fapp/merge_requests") return [200, Number(url.searchParams.get("page") ?? 1) === 1 ? [merge] : []];
    if (path === "/projects/grp%2Fsub%2Fapp/merge_requests/5") return [200, merge];
    return [404, {}];
  });
  const w = await world({ now: () => Date.now() + ahead, tickMs: 50, gitAllow: `127.0.0.1:${lab.port}` }, randomBytes(32).toString("base64"));
  try {
    const [ann, bob] = [w.person("ann-gc"), w.person("bob-gc")] as [Person, Person];
    w.db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(ann.id);
    const ws = (await w.call(ann, "POST", "/workspaces", { name: "gitclock" })).body.id as string;
    const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `/workspaces/${ws}${path}`, body);
    await w.call(bob, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
    const prefix = (await w.call(ann, "GET", `/workspaces/${ws}`)).body.prefix as string;
    const task = async (): Promise<{ id: string; code: string }> => { const made = (await api(ann, "POST", "/tasks", { title: "t" })).body; return { id: made.id, code: `${prefix}-${made.number}` }; };
    const linked = async (id: string): Promise<any[]> => (await api(ann, "GET", `/tasks/${id}/pull-requests`)).body.pulls;
    const states = async (): Promise<unknown> => (await api(bob, "GET", "/git/repositories")).body.repositories?.map((one: any) => [one.name, one.provider, one.source?.account ?? null, one.state]);
    const connect = (provider: string, instanceUrl: string, token: string): Promise<any> => api(ann, "POST", "/git/connections", { provider, instanceUrl, token });

    check("a private address nobody allowed is refused", code(await connect("gitea", tea.url, GT)), [400, "address_not_allowed"]);
    const allow = (who: Person, method: string, body?: unknown, entry = ""): Promise<any> => w.call(who, method, `/git/allow${entry === "" ? "" : `/${encodeURIComponent(entry)}`}`, body);
    check("only an admin of the server sees or changes the list", [(await allow(bob, "GET")).status, (await allow(bob, "POST", { entry: "1.2.3.4" })).status], [403, 403]);
    check("what no list opens is not taken", await Promise.all(["169.254.169.254", "0.0.0.0", "not a host", "", "169.254.0.0/16"].map(async (entry) => code(await allow(ann, "POST", { entry }))[0])), [400, 400, 400, 400, 400]);
    const added = await allow(ann, "POST", { entry: `127.0.0.1:${tea.port}` });
    check("one is added beside the variable's", [added.status, added.body.entries?.map((one: any) => [one.entry, one.from])], [201, [[`127.0.0.1:${lab.port}`, "settings"], [`127.0.0.1:${tea.port}`, "page"]]]);
    check("twice is said, and the variable's stays", [code(await allow(ann, "POST", { entry: `127.0.0.1:${tea.port}` })), code(await allow(ann, "DELETE", undefined, `127.0.0.1:${lab.port}`))], [[409, "entry_exists"], [409, "entry_from_settings"]]);

    const one = await task();
    pulls.push({ number: 1, title: `${one.code} at home`, state: "open", merged: false, updated: Date.now() - 90 * 24 * 60 * MINUTE, sha: "a".repeat(40) });
    const old = await task();
    pulls.push({ number: 2, title: `${old.code} long merged`, state: "closed", merged: true, updated: Date.now() - 30 * 24 * 60 * MINUTE, sha: "c".repeat(40) });
    const gt = (await connect("gitea", tea.url, GT)).body.connection;
    const gl = (await connect("gitlab", lab.url, GL)).body.connection;
    const list = await api(ann, "GET", `/git/connections/${gt.id}/repositories`);
    check("a token's account lists what it sees, under the address one connected to", list.body.repositories?.map((each: any) => [each.fullName, each.cloneUrl, each.private, each.archived]), [["Lake/Shop", `${tea.url}/Lake/Shop.git`, true, false], ["lake/site", `${tea.url}/lake/site.git`, true, true]]);
    check("GitLab's as well", (await api(ann, "GET", `/git/connections/${gl.id}/repositories`)).body.repositories?.map((each: any) => [each.fullName, each.cloneUrl]), [["grp/sub/app", `${lab.url}/grp/sub/app.git`]]);
    check("the list is staff's", [(await api(bob, "GET", `/git/connections/${gt.id}/repositories`)).status, (await api(ann, "GET", "/git/connections/gc_nothing/repositories")).status], [403, 404]);
    check("nothing is read before it is listed", [asked.some((path) => path.includes("/pulls")), (await linked(one.id)).length], [false, 0]);

    await api(ann, "PATCH", "", { repos: [{ url: `${tea.url}/Lake/Shop.git` }, { url: `${tea.url}/lake/none` }, { url: `ssh://git@127.0.0.1/lake/shop2.git` }, { url: "https://codeberg.org/a/b" }, { url: `${lab.url}/grp/sub/app` }] });
    check("listed, its open one finds its task with no hook, however old", await until(async () => (await linked(one.id))[0]?.title), `${one.code} at home`);
    check("one merged before the account came moves nothing", [(await linked(old.id)).length, (await api(ann, "GET", `/tasks/${old.id}`)).body.status === "done"], [0, false]);
    check(
      "each listed one says through whom it is seen",
      await until(async () => { const said = (await states()) as any[]; return said?.[0]?.[3] === "followed" && said[1]?.[3] === "unseen" && said[4]?.[3] === "followed" ? said.filter((_one, at) => at !== 2) : null; }),
      [["Lake/Shop", "gitea", "lake", "followed"], ["lake/none", "gitea", "lake", "unseen"], ["a/b", null, null, "none"], ["grp/sub/app", "gitlab", "lab-bot", "followed"]],
    );
    checks.set("a".repeat(40), "failure");
    ahead += 3 * MINUTE;
    check("its checks are read too", await until(async () => ((await linked(one.id))[0]?.checks?.conclusion === "failed" ? "failed" : null)), "failed");
    checks.set("a".repeat(40), "success");
    ahead += 11 * MINUTE;
    check("and read again", await until(async () => ((await linked(one.id))[0]?.checks?.conclusion === "passed" ? "passed" : null)), "passed");
    pulls[0] = { ...pulls[0]!, state: "closed", merged: true, updated: Date.now() + ahead };
    ahead += 3 * MINUTE;
    check("its merge moves the task", await until(async () => ((await api(ann, "GET", `/tasks/${one.id}`)).body.status === "done" ? "done" : null)), "done");

    const later = await task();
    labTask = later.code;
    ahead += 3 * MINUTE;
    labAt = Date.now() + ahead - behind;
    check("GitLab's is read the same way, with its pipeline", await until(async () => { const got = (await linked(later.id))[0]; return got?.checks?.conclusion === "passed" ? [got.provider, got.number, got.state] : null; }), ["gitlab", 5, "open"]);

    await api(ann, "PATCH", "", { github: { enabled: false, autoLink: true, sidebar: true, mergeStatus: "done" } });
    const muted = await task();
    pulls.push({ number: 3, title: `${muted.code} while off`, state: "open", merged: false, updated: Date.now() + ahead, sha: "d".repeat(40) });
    ahead += 3 * MINUTE;
    const reads = (): number => asked.filter((path) => /\/shop\/pulls\?/i.test(path)).length;
    const had = reads();
    await until(async () => reads() > had + 1 || (ahead += MINUTE) === 0);
    check("the switch is of every host", (await linked(muted.id)).length, 0);
    check("by hand its address is enough", [(await api(ann, "POST", `/tasks/${muted.id}/pull-requests`, { url: `${tea.url}/Lake/Shop/pulls/3` })).status, (await linked(muted.id)).length], [200, 1]);
    check("one of a repository nobody listed is not read", code(await api(ann, "POST", `/tasks/${muted.id}/pull-requests`, { url: `${tea.url}/lake/site/pulls/1` })), [404, "pull_not_seen"]);

    refused = true;
    ahead += 20 * MINUTE;
    check("a key refused is said of the account and of what it covers", await until(async () => ((await states()) as any[])?.[0]?.[3] === "failing" ? (await api(ann, "GET", "/git/connections")).body.connections.find((each: any) => each.id === gt.id)?.problem : null), "unauthorized");
    const calls = asked.length;
    ahead += 10 * MINUTE;
    await new Promise((resolve) => setTimeout(resolve, 300));
    check("and it is left alone for an hour", asked.length - calls, 0);
    refused = false;
    await connect("gitea", tea.url, GT);
    check("a new key brings it back at once", await until(async () => ((await states()) as any[])?.[0]?.[3] === "followed" ? "followed" : null), "followed");
    check("taken from the list, the address is closed again", [(await allow(ann, "DELETE", undefined, `127.0.0.1:${tea.port}`)).status, code(await connect("gitea", tea.url, GT))], [204, [400, "address_not_allowed"]]);
    check("no key is in what is said", [GL, GT].filter((key) => asked.join().includes(key)), []);
  } finally {
    await w.close();
    tea.close();
    lab.close();
  }
}
