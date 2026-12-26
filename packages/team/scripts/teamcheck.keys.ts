import { hashPassword } from "../../control-plane/src/password.js";
import { check, sleep, world } from "./teamcheck.world.js";

/** Keys with an end, a scope and a workspace, as the team server holds them to it. */
export async function keys(): Promise<void> {
  const w = await world({ publicUrl: "https://team.example" });
  try {
    const me = w.person("kim");
    const page = w.signedIn(me);
    w.db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(me.id, await hashPassword("a long enough password here", "authenticated"), Date.now());
    const one = (await w.call(me, "POST", "/workspaces", { name: "one" })).body;
    const two = (await w.call(me, "POST", "/workspaces", { name: "two" })).body;
    const mint = async (ws: string, more: object, who = page) => w.call(who, "POST", `/workspaces/${ws}/keys`, { currentPassword: "a long enough password here", ...more });
    const made = await mint(one.id, { name: "bound", scopes: ["full"] });
    check("page mints a bound key through the team server", made.status, 201);
    const bound = { id: me.id, key: made.body.apiKey };
    const reader = { id: me.id, key: (await mint(one.id, { name: "r", scopes: ["mcp:read"] })).body.apiKey };
    const writer = { id: me.id, key: (await mint(two.id, { name: "w", scopes: ["mcp:write"] })).body.apiKey };
    check("a key cannot mint", [(await mint(one.id, { name: "x" }, bound)).status, (await mint(one.id, { name: "x" }, me)).body.error.code], [403, "session_required"]);
    check("not a member", (await mint("nope", { name: "x" })).status, 404);
    const code = async (who: any, path: string) => { const a = await w.call(who, "GET", path); return [a.status, a.body.error?.code]; };
    check("tools key on team routes", await code(reader, "/workspaces"), [403, "key_scope"]);
    check("bound listing", (await w.call(bound, "GET", "/workspaces")).body.workspaces.map((x: any) => x.id), [one.id]);
    check("bound inbox", (await w.call(bound, "GET", "/inbox/summary")).body.workspaces.map((x: any) => x.id), [one.id]);
    check("bound own", (await w.call(bound, "GET", `/workspaces/${one.slug}/tasks`)).status, 200);
    check("bound other", await code(bound, `/workspaces/${two.id}/tasks`), [403, "key_workspace"]);
    check("bound ticket other", (await w.call(bound, "POST", `/workspaces/${two.id}/tickets`, {})).status, 403);
    const rpc = async (who: any, method: string, params: object = {}, path = "/mcp") => {
      const r = await fetch(`${w.url}${path}`, { method: "POST", headers: { authorization: `Bearer ${who.key}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      return { status: r.status, body: (await r.json()) as any };
    };
    const listed = await rpc(reader, "tools/list");
    check("the tools' address answers a reading key", listed.status, 200);
    {
      check("reader lists only reading tools", listed.body.result.tools.every((t: any) => t.annotations.readOnlyHint), true);
      check("writer lists writing tools", (await rpc(writer, "tools/list")).body.result.tools.some((t: any) => !t.annotations.readOnlyHint), true);
      const other = await rpc(reader, "tools/call", { name: "list_members", arguments: { workspace: two.id } });
      check("naming another workspace", JSON.parse(other.body.result.content[0].text).error.code, "key_workspace");
      const write = await rpc(reader, "tools/call", { name: "create_task", arguments: { title: "t" } });
      check("reader cannot write", JSON.parse(write.body.result.content[0].text).error.code, "read_only");
    }
    const stranger = { id: me.id, key: (await mint(two.id, { name: "s", scopes: ["mcp:write"] })).body.apiKey as string };
    check("a key for tools opens no page of another door", [await code(stranger, `/workspaces/${two.id}/tasks`), await code(stranger, "/machines"), (await w.call(stranger, "POST", `/workspaces/${two.id}/tickets`, {})).status], [[403, "key_scope"], [403, "key_scope"], 403]);
    const hidden = (await w.call(me, "POST", `/workspaces/${two.id}/tasks`, { title: "hidden" })).body.id as string;
    check("a thing of another workspace is not there for a bound key", (await w.call(bound, "GET", `/workspaces/${one.id}/tasks/${hidden}`)).status, 404);
    check("nor is it named by asking for that workspace by its address or in the query", [(await w.call(bound, "GET", `/workspaces/${two.slug}/tasks/${hidden}`)).status, JSON.stringify((await w.call(bound, "GET", `/search?q=hidden&workspace=${two.id}`)).body).includes(hidden)], [403, false]);
    const ann = w.person("ann-ks");
    check("wrong words are refused", [(await mint(one.id, { name: "" })).status, (await mint(one.id, { name: "x", scopes: ["root"] })).status, (await mint(one.id, { name: "x", days: -4 })).status, (await mint(one.id, { name: "x" }, w.signedIn(ann))).status >= 400], [400, 400, 400, true]);
    w.db.prepare("UPDATE api_keys SET expires_at = ? WHERE name = 'r'").run(Date.now() + 1500);
    await sleep(300);
    await rpc(reader, "tools/list");
    await sleep(1500);
    check("ended on mcp", (await rpc(reader, "tools/list")).status, 401);
    await w.call(ann, "POST", `/links/${(await w.call(me, "POST", `/workspaces/${two.id}/links`, { role: "member" })).body.code}/join`, {});
    w.db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(ann.id, await hashPassword("a long enough password here", "authenticated"), Date.now());
    const hers = { id: ann.id, key: (await mint(two.id, { name: "a" }, w.signedIn(ann))).body.apiKey as string };
    const before = (await w.call(hers, "GET", `/workspaces/${two.id}/tasks`)).status;
    await w.call(me, "DELETE", `/workspaces/${two.id}/members/${ann.id}`);
    const after = (await w.call(hers, "GET", `/workspaces/${two.id}/tasks`)).status;
    check("a key does no more than its person may: put out, it opens nothing", [before, after >= 400], [200, true]);
    await w.call(page, "DELETE", `/workspaces/${one.id}`, { name: "one" });
    check("deleting the workspace deletes its keys", w.db.prepare("SELECT name FROM api_keys WHERE workspace_id = ?").all(one.id), []);
  } finally {
    await w.close();
  }
}
