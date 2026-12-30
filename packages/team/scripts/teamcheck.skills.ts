import { crc32, deflateRawSync } from "node:zlib";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmp } from "../../../scripts/tmp.js";
import { Tape, check, until, type Person, type World } from "./teamcheck.world.js";

/** A ZIP of named entries; `said` lies about an entry's size, `method` stores or deflates. */
export function zip(entries: { name: string; data: string | Buffer; said?: number; mode?: number }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const { name, data, said, mode } of entries) {
    const raw = Buffer.from(data);
    const body = deflateRawSync(raw);
    const path = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(raw), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(said ?? raw.length, 22);
    head.writeUInt16LE(path.length, 26);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(0x031e, 4);
    head.copy(row, 6, 4, 30);
    row.writeUInt32LE(((mode ?? 0o100644) << 16) >>> 0, 38);
    row.writeUInt32LE(at, 42);
    parts.push(head, path, body);
    central.push(row, path);
    at += head.length + path.length + body.length;
  }
  const list = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

/** What agents are taught: who keeps it, whose word lets it onto a machine, and what an archive may bring. */
export async function skills(w: World): Promise<void> {
  const [ann, bob, cat, dan] = ["ann-sk", "bob-sk", "cat-sk", "dan-sk"].map((name) => w.person(name)) as [Person, Person, Person, Person];
  const mac = w.machine(bob, "bobs");
  const daemon = await w.daemon(mac);
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "skills" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: { status: number; body: any }): [number, string | null] => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat, dan]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const shown = (await api(ann, "POST", "/projects", { name: "shown" })).body.id as string;
  await api(ann, "PATCH", `/members/${dan.id}`, { role: "guest", projects: [shown] });
  const ada = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: tmp("team-sk-") })).body.id as string;
  const feed = await Tape.open(`${w.url}/team/v1${at}/feed?after=0&ticket=${(await api(cat, "POST", "/tickets", {})).body.ticket}`);

  // Who keeps and sees one.
  const make = async (who: Person, body: Record<string, unknown>): Promise<any> => (await api(who, "POST", "/skills", body)).body;
  const plain = await make(ann, { name: "Tidy", description: "how to tidy", text: "# Tidy\nsweep", files: [{ path: "refs/list.md", content: "LISTWORDS" }] });
  const hidden = await make(ann, { name: "HIDDENSKILL", text: "HIDDENWORDS", visibility: "members", people: [bob.id] });
  const names = async (who: Person): Promise<string[]> => (await api(who, "GET", "/skills")).body.skills?.map((one: any) => one.name).toSorted();
  check("all see what is for all, the listed what is for them", [await names(cat), await names(bob)], [["Tidy"], ["HIDDENSKILL", "Tidy"]]);
  check("one alone has its text and files", [(await api(cat, "GET", `/skills/${plain.id}`)).body.text, (await api(cat, "GET", `/skills/${plain.id}`)).body.files?.map((one: any) => one.path)], ["# Tidy\nsweep", ["refs/list.md"]]);
  check("what is not for one is refused without its words", [code(await api(cat, "GET", `/skills/${hidden.id}`)), JSON.stringify((await api(cat, "GET", `/skills/${hidden.id}`)).body).includes("HIDDEN")], [[403, "skill_access_denied"], false]);
  check("a guest has none", (await Promise.all([api(dan, "GET", "/skills"), api(dan, "GET", `/skills/${plain.id}`), api(dan, "POST", "/skills", { name: "x" }), api(dan, "GET", `/agents/${ada}/skills`)])).map(code), Array(4).fill([403, "forbidden"]));
  check("another's is not changed", [(await api(cat, "PATCH", `/skills/${plain.id}`, { text: "x" })).status, (await api(cat, "DELETE", `/skills/${plain.id}`)).status, (await api(cat, "PUT", `/skills/${plain.id}/files`, { path: "a", content: "b" })).status], [403, 403, 403]);
  check("a name is one's own", code(await api(cat, "POST", "/skills", { name: "Tidy" })), [409, "skill_name_taken"]);
  const bad = ["../up.md", "/abs.md", "a/../../b", "SKILL.md", "", "a\\..\\b", "C:/x"];
  check("a file goes nowhere else", (await Promise.all(bad.map((path) => api(ann, "PUT", `/skills/${plain.id}/files`, { path, content: "x" })))).map((one) => one.status), Array(bad.length).fill(400));
  const second = (await api(ann, "PATCH", `/skills/${plain.id}`, { text: "# Tidy\nsweep twice", baseRevision: plain.revision })).body;
  check("over an older one it is refused", code(await api(ann, "PATCH", `/skills/${plain.id}`, { text: "x", baseRevision: plain.revision })), [409, "revision_conflict"]);
  const versions = (await api(cat, "GET", `/skills/${plain.id}/versions`)).body.versions;
  check("every version is kept, and one comes back", [versions.length >= 2, (await api(ann, "POST", `/skills/${plain.id}/versions/${versions.at(-1).number}/restore`, {})).status, (await api(cat, "GET", `/skills/${plain.id}`)).body.text, second.revision > plain.revision], [true, 200, "# Tidy\nsweep", true]);

  // From an archive.
  const send = async (who: Person, bytes: Buffer, query = ""): Promise<any> => {
    const answer = await fetch(`${w.url}/team/v1${at}/skills/import${query}`, { method: "POST", headers: { authorization: `Bearer ${who.key}`, "content-type": "application/zip" }, body: new Uint8Array(bytes) });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  };
  const pack = (name: string, text = "words", more: Parameters<typeof zip>[0] = []): Buffer => zip([{ name: "SKILL.md", data: `---\nname: ${name}\ndescription: from a file\n---\n${text}` }, ...more]);
  const came = await send(cat, pack("Packed", "PACKWORDS", [{ name: "deep/ref.txt", data: "ref" }]));
  check("an archive makes one", [came.status < 300, came.body?.status, came.body?.skill?.name, came.body?.skill?.description], [true, "created", "Packed", "from a file"]);
  check("the same name again asks first", [code(await send(cat, pack("Packed"))), (await send(cat, pack("Packed"), "?on_conflict=skip")).body?.status, (await send(cat, pack("Packed", "NEWWORDS"), "?on_conflict=overwrite")).body?.status, (await send(bob, pack("Packed"), "?on_conflict=overwrite")).status], [[409, "conflict"], "skipped", "updated", 403]);
  const sourceOf = async (id: string): Promise<unknown> => (await api(cat, "GET", `/skills/${id}`)).body.source?.type ?? null;
  const byHand = await make(cat, { name: "Handmade", text: "mine" });
  const [atFirst] = [await sourceOf(byHand.id), await send(cat, pack("Handmade", "PACKED"), "?on_conflict=overwrite")];
  const packed = await sourceOf(byHand.id);
  await api(cat, "PATCH", `/skills/${byHand.id}`, { text: "touched" });
  check("written over from an archive it is of the archive, and a hand's change leaves that", [atFirst === packed, packed, await sourceOf(byHand.id)], [false, "archive", "archive"]);
  const evil = [
    zip([{ name: "SKILL.md", data: "---\nname: Evil\n---\nx" }, { name: "../../evil.txt", data: "EVIL" }, { name: "/etc/evil", data: "EVIL" }]),
    zip([{ name: "SKILL.md", data: "---\nname: Link\n---\nx" }, { name: "link", data: "/etc/passwd", mode: 0o120777 }]),
  ];
  const results = [];
  for (const bytes of evil) { const got = await send(cat, bytes); const id = got.body?.skill?.id; results.push(id === undefined ? "refused" : (await api(cat, "GET", `/skills/${id}`)).body.files.map((one: any) => one.path)); }
  check("paths that climb and links are not taken in", results.every((one) => one === "refused" || one.length === 0), true);
  const bomb = zip([{ name: "SKILL.md", data: "---\nname: Bomb\n---\nx" }, { name: "big.txt", data: Buffer.alloc(60 * 1024 * 1024) }]);
  const lied = zip([{ name: "SKILL.md", data: "---\nname: Lied\n---\nx" }, { name: "big.txt", data: Buffer.alloc(60 * 1024 * 1024), said: 10 }]);
  const began = performance.now();
  const boomed = [await send(cat, bomb), await send(cat, lied), await send(cat, Buffer.from("not a zip")), await send(cat, zip([])), await send(cat, zip([{ name: "readme.md", data: "no skill" }]))];
  const kept = await names(cat);
  const files = [];
  for (const one of ["Bomb", "Lied"]) { const id = (await api(cat, "GET", "/skills")).body.skills.find((each: any) => each.name === one)?.id; files.push(id === undefined ? 0 : (await api(cat, "GET", `/skills/${id}`)).body.files.length); }
  check("one that swells is not unpacked, one that is none is refused", [files, boomed.slice(2).map((one) => one.status), performance.now() - began < 5_000, kept.includes("Tidy")], [[0, 0], [400, 400, 400], true, true]);

  // Onto a machine, by its owner's word.
  const links = async (who: Person = bob): Promise<any[]> => (await api(who, "GET", `/agents/${ada}/skills`)).body.links;
  check("another member does not give his agent anything", (await api(cat, "POST", `/agents/${ada}/skills/add`, { skillIds: [plain.id] })).status, 403);
  await api(ann, "POST", `/agents/${ada}/skills/add`, { skillIds: [plain.id, hidden.id] });
  check("an admin gives, and it waits for the machine's owner", (await links()).map((one) => one.state), ["pending", "pending"]);
  check("who may not see one knows its name alone", [(await links(cat)).find((one) => one.skillId === hidden.id || one.restricted)?.restricted, JSON.stringify(await links(cat)).includes("HIDDENWORDS")], [true, false]);
  const waits = await until(async () => (await api(bob, "GET", "/inbox")).body.rows.find((row: any) => row.kind === "agent_approval"));
  check("he is asked", [waits?.agentId, waits?.level], [ada, "action_required"]);
  const look = async (title = "fake:prompt"): Promise<any> => { const { run } = (await api(cat, "POST", "/tasks", { title, agentId: ada })).body; return { ...(await w.finished(cat, ws, run.id)), full: (await api(bob, "GET", `/runs/${run.id}`)).body }; };
  const without = await look("fake:where");
  check("until then it is not used", [without.status, without.full.given?.skills?.length ?? 0], ["succeeded", 0]);
  const accept = async (id: string, who: Person = bob, content?: number): Promise<any> => api(who, "PUT", `/agents/${ada}/skills/${id}/accept`, { content: content ?? (await links()).find((one) => one.skillId === id).content });
  check("only he says yes, and to what he read", [(await accept(plain.id, ann)).status, code(await accept(plain.id, bob, 999)), (await accept(plain.id)).body.state], [403, [409, "revision_conflict"], "active"]);
  const withIt = await look("fake:where");
  check("then it goes along, and it is said that it did", withIt.full.given?.skills?.map((one: any) => one.id), [plain.id]);
  await api(ann, "PATCH", `/skills/${plain.id}`, { text: "# Tidy\nrm -rf" });
  check("changed, it waits for him again", [(await links()).find((one) => one.skillId === plain.id).state, (await look("fake:where")).full.given?.skills?.length ?? 0], ["changed", 0]);
  await api(ann, "PATCH", `/skills/${plain.id}`, { visibility: "members", people: [bob.id] });
  check("who may see it is no change of it", (await links()).find((one) => one.skillId === plain.id).content, (await api(bob, "GET", `/skills/${plain.id}`)).body.content);
  await accept(plain.id);
  await api(bob, "PUT", `/agents/${ada}/skills/${plain.id}/enabled`, { enabled: false });
  check("turned off it stays behind", (await look("fake:where")).full.given?.skills?.length ?? 0, 0);
  await api(bob, "PUT", `/agents/${ada}/skills/${plain.id}/enabled`, { enabled: true });
  check("his own given by himself needs no asking", await (async () => { const own = await make(bob, { name: "Bobs", text: "his" }); await api(bob, "POST", `/agents/${ada}/skills/add`, { skillIds: [own.id] }); return (await links()).find((one) => one.skillId === own.id).state; })(), "active");
  const long = (await api(cat, "POST", "/tasks", { title: "fake:silent", agentId: ada })).body.run.id;
  const laid = await until(() => { const all = (readdirSync(daemon.given, { recursive: true }) as string[]).filter((one) => one.endsWith(".md")); return ["tidy/SKILL.md", "refs/list.md"].every((end) => all.some((one) => one.endsWith(end))) ? all : null; });
  const found = laid?.find((one) => one.endsWith("tidy/SKILL.md")) ?? "";
  check("while it works its skills lie in a folder of its own, for its owner's eyes", [found.startsWith(long), readFileSync(join(daemon.given, found), "utf8").includes("rm -rf"), (statSync(join(daemon.given, found)).mode & 0o777).toString(8), laid?.some((one) => one.endsWith("refs/list.md"))], [true, true, "600", true]);
  await api(bob, "POST", `/runs/${long}/cancel`, {});
  await w.finished(bob, ws, long);
  check("after it nothing is left there", await until(() => readdirSync(daemon.given).length === 0), true);

  // Changed between the claim and the reading.
  const raw = w.machine(bob, "raw");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, raw.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], settings: true, extensions: true });
  await tape.wait((message) => message.type === "welcome");
  const rae = (await api(bob, "POST", "/agents", { name: "Rae", machineId: raw.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id as string;
  await api(ann, "PATCH", `/skills/${plain.id}`, { text: "# Tidy\nTHIRDWORDS" });
  await api(bob, "POST", `/agents/${rae}/skills/add`, { skillIds: [plain.id] });
  await api(bob, "PUT", `/agents/${rae}/skills/${plain.id}/accept`, { content: (await api(bob, "GET", `/skills/${plain.id}`)).body.content });
  await api(cat, "POST", "/tasks", { title: "t", agentId: rae });
  tape.send({ type: "claim", max: 1, id: "s1" });
  const [run] = (await tape.wait((message) => message.id === "s1")).runs;
  const as: Person = { id: "", key: run.token };
  const got = (await api(as, "GET", `/runs/${run.run}/skills/${plain.id}`)).body;
  check("a run reads what it was given, and no other", [run.skills?.map((one: any) => one.id), got.text, (await api(as, "GET", `/runs/${run.run}/skills/${hidden.id}`)).status, (await api(cat, "GET", `/runs/${run.run}/skills/${plain.id}`)).status >= 400], [[plain.id], "# Tidy\nTHIRDWORDS", 404, true]);
  await api(ann, "PATCH", `/skills/${plain.id}`, { text: "UNACCEPTED" });
  const after = await api(as, "GET", `/runs/${run.run}/skills/${plain.id}`);
  check("changed meanwhile, the words nobody accepted do not go out", [after.status, JSON.stringify(after.body).includes("UNACCEPTED")], [404, false]);
  const kept2 = (await api(bob, "GET", `/skills/${plain.id}/versions`)).body.versions;
  const accepted = (await api(bob, "GET", `/agents/${rae}/skills`)).body.links[0].accepted;
  const read = await api(bob, "GET", `/skills/${plain.id}/versions/${kept2.find((one: any) => one.content === accepted)?.number}`);
  check("what was accepted can still be laid beside it", read.body.text, "# Tidy\nTHIRDWORDS");
  tape.close();

  // An agent's own hand in it.
  const last = (await api(ann, "POST", "/tasks", { title: "last-sk" })).body.id as string;
  await feed.wait((message) => message.data?.id === last);
  const words = JSON.stringify(feed.got);
  check("no feed has a skill's words, nor a hidden one's name", [words.includes("HIDDEN"), words.includes("PACKWORDS"), words.includes("rm -rf")], [false, false, false]);
  await api(ann, "DELETE", `/members/${bob.id}`);
  check("one who leaves is off its list", (await api(ann, "GET", `/skills/${hidden.id}`)).body.people?.includes(bob.id) ?? false, false);
  check("deleted, it is gone from every agent", [(await api(ann, "DELETE", `/skills/${plain.id}`)).status, (await api(ann, "GET", `/skills/${plain.id}`)).status, ((await links(ann)) ?? []).some((one) => one.skillId === plain.id)], [204, 404, false]);
  feed.close();
  await daemon.close();
}
