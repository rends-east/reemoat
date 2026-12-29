import { hashPassword } from "../../control-plane/src/password.js";
import { classOf } from "../src/appclass.js";
import { Tape, check, sleep, world, type Person } from "./teamcheck.world.js";

const EVERYONE = { mode: "public_to", targets: [{ type: "workspace" }] };
const PASSWORD = "a long enough password here";

/** Who comes back into a workspace, and what is told to whom. */
export async function doors(): Promise<void> {
  const w = await world({ tickMs: 50 });
  const desk = async (tag: string, roles: Record<string, string>) => {
    const boss = w.person(`boss-${tag}`);
    const id = (await w.call(boss, "POST", "/workspaces", { name: tag })).body.id as string;
    const at = `/workspaces/${id}`;
    const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
    const link = async (who: Person, role: string): Promise<string> => (await api(who, "POST", "/links", { role })).body.code;
    const join = async (who: Person, code: string): Promise<number> => (await w.call(who, "POST", `/links/${code}/join`, {})).status;
    const people: Record<string, Person> = { boss };
    for (const [name, role] of Object.entries(roles)) {
      people[name] = w.person(`${name}-${tag}`);
      await join(people[name], await link(boss, role));
    }
    return { id, at, api, link, join, people: people as Record<string, Person> & { boss: Person; bob: Person; adm: Person } };
  };
  const said = (answer: any): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  const hello = async (key: string): Promise<Tape> => {
    const tape = await Tape.open(`${w.url}/team/v1/machine/link`, key);
    if (tape.status === 101) tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], docs: true });
    return tape;
  };

  try {
    process.stdout.write("  coming back\n");
    {
      const { api, link, join, people: { boss, bob, adm } } = await desk("back", { bob: "member", adm: "admin" });
      const code = await link(boss, "member");
      check("somebody is removed", (await api(boss, "DELETE", `/members/${bob.id}`)).status < 300, true);
      check("the link everybody had no longer lets them in", (await join(bob, code)) >= 400, true);
      check("nor anybody else", (await join(w.person("passer"), code)) >= 400, true);
      const own = await link(adm, "admin");
      await api(adm, "POST", "/invitations", { email: "friend@example.com", role: "admin" });
      const open = (await api(boss, "POST", "/projects", { name: "open" })).body.id;
      check("an admin becomes a guest", (await api(boss, "PATCH", `/members/${adm.id}`, { role: "guest", projects: [open] })).body.role, "guest");
      check("what they had made to let people in ends with it", [(await join(w.person("friend"), own)) >= 400, (await api(boss, "GET", "/invitations")).body.invitations.length], [true, 0]);
      const stays = await link(boss, "member");
      const leaver = w.person("leaver");
      await join(leaver, stays);
      await api(leaver, "POST", "/leave", {});
      check("one who leaves by themselves closes no door of others", await join(leaver, stays), 200);
    }

    process.stdout.write("  who is told\n");
    {
      const { at, api, people: { boss, bob, adm } } = await desk("told", { bob: "member", adm: "admin" });
      await api(boss, "POST", "/invitations", { email: "newcomer@example.com", role: "admin" });
      const seen = async (who: Person): Promise<number> => (await api(who, "GET", "/invitations")).body.invitations.length;
      check("invitations are listed to staff", [await seen(boss), await seen(adm), await seen(bob)], [1, 1, 0]);

      const up = async (query: string): Promise<string> => {
        const answer = await fetch(`${w.url}/team/v1${at}/files?name=x.txt${query}`, { method: "POST", headers: { authorization: `Bearer ${boss.key}`, "content-type": "application/octet-stream" }, body: "IN THE FILE" });
        return ((await answer.json()) as { id: string }).id;
      };
      const read = async (who: Person, file: string): Promise<number> => (await fetch(`${w.url}/team/v1${at}/files/${file}/content`, { headers: { authorization: `Bearer ${who.key}` } })).status;
      const held = async (visibility: string): Promise<string> => {
        const file = await up("&doc=1");
        const doc = await api(boss, "POST", "/docs", { title: visibility, visibility, content: `![x](attachment://${file})` });
        check(`a ${visibility} document holds a file`, doc.status, 201);
        return file;
      };
      const [shut, open] = [await held("private"), await held("workspace")];
      check("a file is read by who sees its document", [await read(boss, shut), await read(bob, shut), await read(bob, open)], [200, 404, 200]);

      const task = (await api(boss, "POST", "/tasks", { title: "t" })).body.id;
      const comment = (await api(boss, "POST", `/tasks/${task}/comments`, { text: "SAID ONCE" })).body;
      const gone = comment.comment?.id ?? comment.id;
      await api(boss, "DELETE", `/tasks/${task}/comments/${gone}`);
      await api(boss, "DELETE", `/comments/${gone}`);
      const whole = (await api(boss, "POST", "/tasks", { title: "TITLED ONCE", description: "DESCRIBED ONCE" })).body.id;
      await api(boss, "PATCH", `/tasks/${whole}`, { title: "TITLED TWICE" });
      await api(boss, "POST", `/tasks/${whole}/comments`, { text: "WRITTEN ONCE" });
      check("a task is deleted", (await api(boss, "DELETE", `/tasks/${whole}`)).status < 300, true);
      const tape = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(bob, "POST", "/tickets", {})).body.ticket}`);
      await sleep(500);
      check("a deleted comment's words are in no earlier event", [tape.got.length > 3, JSON.stringify(tape.got).includes("SAID ONCE")], [true, false]);
      check("nor a deleted task's", /TITLED|DESCRIBED ONCE|WRITTEN ONCE/.test(JSON.stringify(tape.got)), false);
      tape.close();
    }

    process.stdout.write("  a key of one workspace\n");
    {
      const kim = w.person("kim-doors");
      w.db.prepare("INSERT INTO user_passwords (user_id, hash, updated_at) VALUES (?, ?, ?)").run(kim.id, await hashPassword(PASSWORD, "authenticated"), Date.now());
      const make = async (name: string): Promise<string> => (await w.call(kim, "POST", "/workspaces", { name })).body.id;
      const [one, two] = [await make("one"), await make("two")];
      const mac = w.machine(kim, "mac");
      const tape = await hello(mac.key);
      await tape.wait((m) => m.type === "welcome");
      const agent = async (ws: string): Promise<string> => (await w.call(kim, "POST", `/workspaces/${ws}/agents`, { name: "A", machineId: mac.id, harness: "claude", cwd: "/tmp/x", access: EVERYONE })).body.id;
      const [near, far] = [await agent(one), await agent(two)];
      const squad = (await w.call(kim, "POST", `/workspaces/${two}/squads`, { name: "crew", leaderId: far })).body.id;
      const key = (await w.call(w.signedIn(kim), "POST", `/workspaces/${one}/keys`, { proof: { kind: "password", password: PASSWORD }, name: "b", scopes: ["full"] })).body.apiKey;
      check("made with the proof the account asks", typeof key, "string");
      const bring = (who: Person): Promise<any> => w.call(who, "POST", `/workspaces/${one}/squads/import`, { squadId: squad, workspaceId: two, agentId: near, members: [{ type: "agent", id: far }] });
      check("it brings nothing out of another", said(await bring({ id: kim.id, key })), [403, "key_workspace"]);
      check("its person does", (await bring(kim)).status, 201);
      tape.close();
    }

    process.stdout.write("  a machine taken off\n");
    {
      const { api, people: { boss } } = await desk("off", {});
      const mac = w.machine(boss, "mac");
      const first = await hello(mac.key);
      await first.wait((m) => m.type === "welcome");
      const agent = (await api(boss, "POST", "/agents", { name: "A", machineId: mac.id, harness: "claude", cwd: "/tmp/x" })).body.id;
      check("it is taken off", (await w.call(boss, "DELETE", `/machines/${mac.id}`)).status, 204);
      await sleep(300);
      first.close();
      const again = await hello(mac.key);
      const welcome = again.status === 101 ? await again.wait((m) => m.type === "welcome", 1_500) : null;
      check("and is not let back by itself", welcome === null, true);
      check("nor listed", (await api(boss, "GET", "/machines")).body.machines.some((one: any) => one.id === mac.id), false);
      void agent;
      if (again.status === 101) again.close();
    }
  } finally {
    await w.close();
  }

  process.stdout.write("  only reading\n");
  const reads = ["get_file", "list_comments", "searchIssues", "list_permissions", "get_email", "list_shared_drives", "get_archive", "download_file", "read_mail", "query_database", "list_drafts", "check_status", "get_mark"];
  check("names that only read", reads.filter((name) => classOf(name) !== "read"), []);
  const acts = ["get_and_delete_file", "find_replace", "fetch_and_send", "search_and_update", "list_remove_item", "read_write_file", "export_and_publish", "query_execute", "check_run_command", "download_and_invoke", "run_query", "execute_sql", "exec_read", "queryUpdate", "show_drop_table"];
  check("names with a doing word in them", acts.filter((name) => classOf(name) === "read"), []);
  check("a statement that changes is no reading", [
    classOf("query", { sql: "SELECT * FROM t" }),
    classOf("query", { sql: "DELETE FROM t" }) === "read",
    classOf("query", { query: "select 1; drop table t" }) === "read",
    classOf("query_database", { statement: "with x as (delete from t returning *) select * from x" }) === "read",
    classOf("search", { query: "how to delete a branch" }),
  ], ["read", false, false, false, "read"]);
}
