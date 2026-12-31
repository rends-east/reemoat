import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { mintSession } from "../../control-plane/src/sessions.js";
import { check, until, world, type Person, type World } from "./teamcheck.world.js";

const PUBLIC = "https://team.example";
const HIDDENWORD = "HIDDENPELICAN";

/** Programs outside, let in by a person: what they may, for whom, and how that ends. */
export async function outside(_: World): Promise<void> {
  const w = await world({ publicUrl: PUBLIC });
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await letIn(w, db);
  } finally {
    await db.end();
    await w.close();
  }
}

async function letIn(w: World, db: pg.Client): Promise<void> {
  const [ann, bob, dan] = ["ann-mo", "bob-mo", "dan-mo"].map((name) => w.person(name)) as [Person, Person, Person];
  const signedIn = (who: Person): Person => ({ ...who, key: mintSession(w.db, who.id, { ip: "127.0.0.1", userAgent: "teamcheck" } as never, null as never).token });
  const [annHere, bobHere, danHere] = [signedIn(ann), signedIn(bob), signedIn(dan)];
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "acme" })).body as { id: string; slug: string };
  const second = (await w.call(ann, "POST", "/workspaces", { name: "second" })).body as { id: string; slug: string };
  const at = `/workspaces/${ws.id}`;
  for (const who of [bob, dan]) await w.call(who, "POST", `/links/${(await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code}/join`, {});
  const shown = (await w.call(ann, "POST", `${at}/projects`, { name: "shown" })).body.id as string;
  const hidden = (await w.call(ann, "POST", `${at}/projects`, { name: `closed ${HIDDENWORD}`, access: "private" })).body.id as string;
  const kept = (await w.call(ann, "POST", `${at}/tasks`, { title: `about ${HIDDENWORD}`, projectId: hidden })).body;
  await w.call(ann, "POST", `${at}/docs`, { title: `mine ${HIDDENWORD}`, content: HIDDENWORD, visibility: "private" });
  await w.call(ann, "PATCH", `${at}/members/${dan.id}`, { role: "guest", projects: [shown] });

  const rpc = async (token: string | null, body: unknown, path = "/mcp"): Promise<{ status: number; body: any; headers: Headers }> => {
    const answer = await fetch(`${w.url}${path}`, { method: "POST", headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
    const text = await answer.text();
    return { status: answer.status, body: text === "" ? null : JSON.parse(text), headers: answer.headers };
  };
  const heard: string[] = [];
  const tool = async (token: string, name: string, args: unknown = {}, path = "/mcp"): Promise<any> => {
    const got = await rpc(token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, path);
    heard.push(JSON.stringify(got.body));
    if (got.body?.result === undefined) return { refused: got.body?.error?.code ?? got.status };
    const text = JSON.parse(got.body.result.content[0].text);
    return got.body.result.isError === true ? { refused: text.error.code } : text;
  };

  // The door.
  const stranger = await rpc(null, { jsonrpc: "2.0", id: 1, method: "ping" });
  check("nobody comes in unknown, and is told where to ask", [stranger.status, /resource_metadata="https:\/\/team\.example\/\.well-known\/oauth-protected-resource/.test(stranger.headers.get("www-authenticate") ?? "")], [401, true]);
  const about = (await (await fetch(`${w.url}/.well-known/oauth-authorization-server`)).json()) as any;
  check("what it is told is on this address and asks for a proof", [Object.values(about).filter((one) => typeof one === "string").every((one) => (one as string).startsWith(PUBLIC)), about.code_challenge_methods_supported], [true, ["S256"]]);
  const hello = await rpc(bob.key, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } });
  check("a person's own key opens it", [hello.body.result.protocolVersion, (await rpc(bob.key, { jsonrpc: "2.0", method: "notifications/initialized" })).status], ["2025-06-18", 202]);
  check("junk is junk in the protocol's words", [(await rpc(bob.key, "{")).body.error.code, (await rpc(bob.key, { jsonrpc: "2.0", id: 1, method: "none" })).body.error.code, (await rpc(bob.key, Array(21).fill({ jsonrpc: "2.0", id: 1, method: "ping" }))).body.error.code, (await rpc(bob.key, `"${"x".repeat(1024 * 1024 + 1)}"`)).status], [-32700, -32601, -32600, 413]);

  // Rights are the person's.
  const names = (await rpc(bob.key, { jsonrpc: "2.0", id: 2, method: "tools/list" })).body.result.tools.map((one: any) => one.name as string);
  check("fourteen tools and none that rules", [names.length, names.filter((name: string) => /delete|remove|invite|secret|key|role/.test(name))], [14, []]);
  const looked = [await tool(bob.key, "search", { query: HIDDENWORD, workspace: ws.id }), await tool(bob.key, "list_tasks", { workspace: ws.id }), await tool(bob.key, "list_docs", { workspace: ws.id }), await tool(bob.key, "get_task", { task: kept.key ?? kept.id, workspace: ws.id }), await tool(bob.key, "get_project", { project: hidden, workspace: ws.id }), (await rpc(bob.key, { jsonrpc: "2.0", id: 3, method: "resources/list" })).body, (await rpc(bob.key, { jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: `reemoat://w/${ws.slug}/projects/${hidden}` } })).body];
  check("what is hidden from a person is hidden from their program", JSON.stringify(looked).includes(HIDDENWORD), false);
  check("another's workspace is not there", [(await tool(bob.key, "list_tasks", { workspace: second.id })).refused, (await rpc(bob.key, { jsonrpc: "2.0", id: 1, method: "ping" }, `/w/${second.slug}/mcp`)).status !== 200], ["not_found", true]);
  check("with two of them it must say which", (await tool(ann.key, "list_tasks")).refused, "workspace_required");
  check("a guest writes no task", (await tool(dan.key, "create_task", { title: "x", workspace: ws.id })).refused !== undefined, true);

  // Writing.
  const made = await tool(bob.key, "create_task", { title: "from outside", description: "one two two", idempotency_key: "k1" });
  const twin = await tool(bob.key, "create_task", { title: "from outside", description: "one two two", idempotency_key: "k1" });
  check("a task sent twice is one", [made.refused, twin.id === made.id], [undefined, true]);
  const torn = await tool(bob.key, "update_task", { task: made.key, title: "changed", description_edits: [{ old: "no such", new: "2" }] });
  const after = (await w.call(ann, "GET", `${at}/tasks/${made.id}`)).body;
  check("a change is made whole or not at all", [torn.refused !== undefined, after.title, after.description], [true, "from outside", "one two two"]);
  await tool(bob.key, "update_task", { task: made.key, title: "changed", description_edits: [{ old: "one", new: "1" }] });
  const whole = (await w.call(ann, "GET", `${at}/tasks/${made.id}`)).body;
  check("and whole it is", [whole.title, whole.description], ["changed", "1 two two"]);
  const doc = await tool(bob.key, "create_doc", { title: "Long", content: "абв \"q\"\n".repeat(20_000) });
  let text = "";
  let from: number | null = 0;
  for (let n = 0; from !== null && n < 40; n += 1) {
    const part: any = await tool(bob.key, "get_doc", { doc_id: doc.id, offset: from });
    text += part.content;
    from = part.next_offset ?? null;
  }
  check("a long text comes in parts and whole", [text === "абв \"q\"\n".repeat(20_000), Math.max(...heard.map((one) => Buffer.byteLength(one))) < 75_000], [true, true]);
  check("nobody overwrites what they have not read", (await tool(bob.key, "edit_doc", { doc_id: doc.id, content: "x" })).refused !== undefined, true);

  // Consent.
  const register = (body: unknown): Promise<any> => rpc(null, body, "/team/v1/oauth/register");
  const client = (await register({ client_name: "Claude <b>x</b>", redirect_uris: ["http://localhost:1/cb"] })).body.client_id as string;
  const badly = await Promise.all(["javascript:alert(1)", "http://evil.example/cb", "https://10.0.0.1/cb", "https://a:b@c.example/", "https://c.example/#x"].map(async (one) => (await register({ redirect_uris: [one] })).status));
  check("no way back to a bad place", badly, [400, 400, 400, 400, 400]);
  const proof = (): { verifier: string; challenge: string } => {
    const verifier = randomBytes(32).toString("base64url");
    return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
  };
  const wish = (challenge: string, more: Record<string, string> = {}): Record<string, string> => ({ client_id: client, redirect_uri: "http://localhost:5555/cb", response_type: "code", code_challenge: challenge, code_challenge_method: "S256", scope: "mcp:read", state: "s1", resource: `${PUBLIC}/mcp`, ...more });
  const screen = (who: Person, asked: Record<string, string>): Promise<any> => w.call(who, "GET", `/oauth/authorize?${new URLSearchParams(asked).toString()}`);
  const first = proof();
  const seen = await screen(bobHere, wish(first.challenge));
  check("the person is shown who asks, where it goes, and the least of it chosen", [seen.status, seen.body.client.name.length > 0, seen.body.redirectUri, seen.body.access, seen.body.workspaces.map((one: any) => one.id)], [200, true, "http://localhost:5555/cb", "ro", [ws.id]]);
  const yes = (who: Person, asked: Record<string, string>, access: string, workspace = ws.id): Promise<any> => w.call(who, "POST", "/oauth/authorize", { ...asked, workspace, access });
  check("a key does not consent, nor a guest, nor to another's workspace", [(await yes(bob, wish(first.challenge), "rw")).status, (await yes(danHere, wish(first.challenge), "rw")).status, (await yes(bobHere, wish(first.challenge), "rw", second.id)).status], [403, 403, 404]);
  const sideways = [wish(first.challenge, { redirect_uri: "https://evil.example/cb" }), wish(first.challenge, { code_challenge_method: "plain" }), wish(first.challenge, { resource: "https://other.example/mcp" }), wish("")];
  check("nor to anywhere but where it registered, nor without a proof", await Promise.all(sideways.map(async (one) => (await yes(bobHere, one, "rw")).status)), [400, 400, 400, 400]);
  const form = async (fields: Record<string, string>): Promise<any> => {
    const answer = await fetch(`${w.url}/team/v1/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: client, ...fields }) });
    return { status: answer.status, body: await answer.json() };
  };
  const grant = async (who: Person, access: string): Promise<{ access_token: string; refresh_token: string; code: string }> => {
    const pair = proof();
    const code = new URL((await yes(who, wish(pair.challenge), access)).body.redirectTo).searchParams.get("code")!;
    return { ...(await form({ grant_type: "authorization_code", code, redirect_uri: "http://localhost:5555/cb", code_verifier: pair.verifier })).body, code };
  };
  const other = proof();
  const code = new URL((await yes(bobHere, wish(other.challenge), "rw")).body.redirectTo).searchParams.get("code")!;
  const stolen = await form({ grant_type: "authorization_code", code, redirect_uri: "http://localhost:5555/cb", code_verifier: proof().verifier });
  const late = await form({ grant_type: "authorization_code", code, redirect_uri: "http://localhost:5555/cb", code_verifier: other.verifier });
  check("a code without its proof is worth nothing, and burnt", [stolen.body.error, late.body.error], ["invalid_grant", "invalid_grant"]);
  const reads = await grant(bobHere, "ro");
  check("let in to read, it reads and does not write", [(await tool(reads.access_token, "get_task", { task: made.key })).refused, (await tool(reads.access_token, "add_comment", { task: made.key, content: "x" })).refused, (await rpc(reads.access_token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body.result.tools.length], [undefined, "read_only", 9]);
  check("its token is good for nothing else", [(await w.call({ ...bob, key: reads.access_token }, "GET", "/workspaces")).status, (await w.call({ ...bob, key: reads.access_token }, "GET", `${at}/tasks`)).status, (await tool(reads.access_token, "list_tasks", { workspace: second.id })).refused !== undefined], [401, 401, true]);
  const writes = await grant(bobHere, "rw");
  const word = await tool(writes.access_token, "add_comment", { task: made.key, content: "SAIDOUTSIDE" });
  const comments = (await w.call(ann, "GET", `${at}/tasks/${made.id}/comments`)).body.comments as any[];
  const mark = comments.find((one) => one.text === "SAIDOUTSIDE");
  check("what it writes is the person's, marked with its name", [word.refused, mark?.author.id, mark?.via?.client?.startsWith("Claude")], [undefined, bob.id, true]);

  // Refreshing, theft and ends.
  const renew = (token: string): Promise<any> => form({ grant_type: "refresh_token", refresh_token: token });
  const [one, two] = await Promise.all([renew(writes.refresh_token), renew(writes.refresh_token)]);
  check("two refreshes at once are no theft", [one.status, two.status, one.body.access_token === two.body.access_token], [200, 200, true]);
  await db.query("UPDATE mcp_tokens SET burnt_at = burnt_at - 60000 WHERE burnt_at IS NOT NULL");
  const burnt = await renew(writes.refresh_token);
  check("a burnt one shown later ends it all", [burnt.body.error, (await rpc(one.body.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status, (await renew(one.body.refresh_token)).body.error], ["invalid_grant", 401, "invalid_grant"]);
  const mine = (await w.call(bob, "GET", "/connections")).body.connections as any[];
  check("a person sees theirs, staff the workspace's, others none", [mine.length, mine[0]?.access, (await w.call(ann, "GET", `${at}/connections`)).body.connections.length, (await w.call(bob, "GET", `${at}/connections`)).status, (await w.call(dan, "GET", "/connections")).body.connections], [1, "ro", 1, 403, []]);
  const log = JSON.stringify([(await w.call(bob, "GET", "/connections/log")).body, (await w.call(ann, "GET", `${at}/connections/log`)).body]);
  check("the log tells of calls and not a word of them", [log.includes("add_comment"), /SAIDOUTSIDE|HIDDENPELICAN|from outside|two two/.test(log)], [true, false]);
  await w.call(bob, "DELETE", `/connections/${mine[0].id as string}`);
  check("ended by hand, it is shut at once", (await rpc(reads.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status, 401);
  const last = await grant(bobHere, "rw");
  await w.call(ann, "PATCH", `${at}/members/${bob.id}`, { role: "guest", projects: [shown] });
  check("made a guest, the program is out", [(await rpc(last.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status, (await renew(last.refresh_token)).body.error], [401, "invalid_grant"]);
  const hers = await grant(annHere, "rw");
  const secrets = [hers.access_token, hers.refresh_token, last.access_token, last.refresh_token, reads.access_token];
  let dump = "";
  for (const { tablename } of (await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows) dump += JSON.stringify((await db.query(`SELECT * FROM "${tablename as string}"`)).rows);
  check("no token is kept as it is", secrets.some((token) => dump.includes(token)), false);

  // The bridge, and the limit.
  const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("../../cli/src/bin.ts", import.meta.url)), "mcp", "--workspace", ws.slug], { env: { PATH: process.env["PATH"], HOME: "/nonexistent", REEMOAT_SERVER: w.url, REEMOAT_API_KEY: ann.key } });
  let out = "";
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "list_tasks", arguments: {} } })}\n`);
  check("the command line carries it from standard input", (await until(() => (out.includes("\n") ? JSON.parse(out.split("\n")[0]!).id : null), 15_000)) ?? null, 7);
  child.kill();
  let answered = 0;
  for (let n = 0; n < 8; n += 1) if ((await rpc(dan.key, Array(20).fill({ jsonrpc: "2.0", id: 1, method: "ping" }))).status === 200) answered += 1;
  check("a batch counts for each it holds, beside the one before", answered, 5);

  // An account switched off takes its programs along, and they do not come back with it.
  const ping = async (): Promise<number> => (await rpc(hers.access_token, { jsonrpc: "2.0", id: 1, method: "ping" })).status;
  const before = await ping();
  w.db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(Date.now(), ann.id);
  const out401 = await until(async () => ((await ping()) === 401 ? 401 : null));
  const spent = (await renew(hers.refresh_token)).body.error;
  w.db.prepare("UPDATE users SET disabled_at = NULL WHERE id = ?").run(ann.id);
  await new Promise((go) => setTimeout(go, 300));
  check("an account switched off loses the programs it let in, for good", [before, out401, spent, await ping()], [200, 401, "invalid_grant", 401]);
}
