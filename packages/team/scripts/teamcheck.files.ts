import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { check, until, FILES, Tape, type Person, type World } from "./teamcheck.world.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAC0lEQVR42mNgQAcAABIAAeRVjecAAAAASUVORK5CYII=", "base64");

const kept = (): string[] => readdirSync(FILES, { recursive: true }).map(String).filter((name) => statSync(join(FILES, name)).isFile());

export async function files(w: World): Promise<void> {
  const [ann, bob] = [w.person("ann-fi"), w.person("bob-fi")];
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "files" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const code = (await w.call(ann, "POST", `${at}/links`, { role: "member" })).body.code;
  await w.call(bob, "POST", `/links/${code}/join`, {});
  const root = `${w.url}/team/v1${at}`;
  const send = async (who: Person, name: string, bytes: Uint8Array | string): Promise<{ status: number; body: any }> => {
    const answer = await fetch(`${root}/files?name=${encodeURIComponent(name)}`, { method: "POST", headers: { authorization: `Bearer ${who.key}`, "content-type": "text/html" }, body: bytes as NonNullable<RequestInit["body"]> });
    return { status: answer.status, body: await answer.json() };
  };
  const get = (who: Person | null, path: string, headers: Record<string, string> = {}): Promise<Response> => fetch(`${root}${path}`, { headers: { ...(who === null ? {} : { authorization: `Bearer ${who.key}` }), ...headers } });
  const refusal = (answer: { status: number; body: any }): unknown => [answer.status, answer.body?.error?.code];

  const picture = await send(ann, "../../etc/pic\n.png", PNG);
  check("a file is taken, with its own type, size and measure", [picture.status, picture.body.type, picture.body.size, picture.body.width, picture.body.height], [201, "image/png", PNG.length, 3, 2]);
  check("and only the last part of its name", [picture.body.name.includes("/"), picture.body.name.includes("\n"), picture.body.name.endsWith(".png")], [false, false, true]);
  check("on disk it is named by its id alone", kept().some((name) => name.includes("pic")), false);
  const id = picture.body.id as string;
  check("a draft is its sender's only", [(await get(ann, `/files/${id}`)).status, (await get(bob, `/files/${id}`)).status, (await get(bob, `/files/${id}/content`)).status], [200, 404, 404]);
  check("an empty one is refused", (await send(ann, "x", "")).status, 400);

  const task = (await w.call(ann, "POST", `${at}/tasks`, { title: "t" })).body.id as string;
  const say = (who: Person, body: unknown): Promise<any> => w.call(who, "POST", `${at}/tasks/${task}/comments`, body);
  check("nobody attaches another's", refusal(await say(bob, { text: "mine", fileIds: [id] })), [409, "file_taken"]);
  check("and then nothing is written", (await w.call(ann, "GET", `${at}/tasks/${task}/comments`)).body.comments.length, 0);
  const said = await say(ann, { text: "", fileIds: [id] });
  check("a comment may be a file alone", [said.status, said.body.comment?.files?.map((one: any) => [one.id, one.commentId === said.body.comment.id])], [201, [[id, true]]]);
  check("one file goes to one place", refusal(await say(ann, { text: "again", fileIds: [id] })), [409, "file_taken"]);
  check("now whoever sees the task sees it", [(await get(bob, `/files/${id}`)).status, ((await (await get(bob, `/tasks/${task}/files`)).json()) as any).files.map((one: any) => one.id)], [200, [id]]);

  const shown = await get(bob, `/files/${id}/content`);
  const safe = (answer: Response): unknown => [answer.headers.get("x-content-type-options"), /sandbox/.test(answer.headers.get("content-security-policy") ?? "")];
  check("a picture is shown, and may do nothing", [shown.status, shown.headers.get("content-type"), /^inline/.test(shown.headers.get("content-disposition") ?? ""), safe(shown), Buffer.from(await shown.arrayBuffer()).equals(PNG)], [200, "image/png", true, ["nosniff", true], true]);
  const SCRIPT = "<script>alert(1)</script>";
  for (const [name, bytes, type, where] of [["page.html", SCRIPT, "text/plain; charset=utf-8", "inline"], ["pic.svg", "<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>", null, "attachment"], ["pic.png", `<html>${SCRIPT}</html>`, "text/plain; charset=utf-8", "inline"]] as const) {
    const made = (await send(ann, name, bytes)).body;
    const answer = await get(ann, `/files/${made.id}/content`);
    check(`${name} with a script in it is read as plain words or comes down as a file`, [(answer.headers.get("content-disposition") ?? "").split(";")[0], type === null || answer.headers.get("content-type") === type, safe(answer)], [where, true, ["nosniff", true]]);
    await answer.arrayBuffer();
    const saved = await get(ann, `/files/${made.id}/content?download=1`);
    check(`and ${name} asked for as a file is a file`, /^attachment/.test(saved.headers.get("content-disposition") ?? ""), true);
    await saved.arrayBuffer();
  }
  const odd = (await send(ann, 'a"b; filename=evil.exe Ж.txt', "words")).body;
  const header = (await get(ann, `/files/${odd.id}/content?download=1`)).headers.get("content-disposition") ?? "";
  check("a strange name cannot break the header", [/^attachment; filename="[^"]*"; filename\*=UTF-8''[\w!#$&+.^`|~%-]+$/.test(header), header.includes("%D0%96")], [true, true]);

  const branded = (...brands: string[]): Buffer => {
    const [major, ...compatible] = brands as [string, ...string[]];
    const box = Buffer.concat([Buffer.alloc(4), Buffer.from(`ftyp${major}\0\0\0\0${compatible.join("")}`, "latin1")]);
    box.writeUInt32BE(box.length, 0);
    return box;
  };
  for (const [brands, type, how] of [
    [["heic", "mif1"], "image/heic", "attachment"],
    [["heix"], "image/heic", "attachment"],
    [["avif"], "image/avif", "inline"],
    [["mif1", "heic"], "image/heic", "attachment"],
    [["mif1", "miaf", "avif"], "image/avif", "inline"],
    [["qt  "], "video/quicktime", "inline"],
    [["M4A "], "audio/mp4", "inline"],
    [["isom", "mp41"], "video/mp4", "inline"],
  ] as const) {
    const made = (await send(ann, "shot", branded(...brands))).body;
    const answer = await get(ann, `/files/${made.id}/content`);
    check(`an ftyp of ${brands.join(" ")} is ${type}`, [made.type, made.width, answer.headers.get("content-disposition")?.split(";")[0]], [type, null, how]);
    await answer.arrayBuffer();
  }

  const long = Buffer.from(Array.from({ length: 3 * 1024 * 1024 }, (_, i) => i % 251));
  const big = (await send(ann, "long.bin", long)).body;
  const part = await get(ann, `/files/${big.id}/content`, { range: "bytes=1000-1999" });
  check("a part of it can be asked for", [part.status, part.headers.get("content-range"), Buffer.from(await part.arrayBuffer()).equals(long.subarray(1000, 2000))], [206, `bytes 1000-1999/${long.length}`, true]);
  check("the end too, and nothing past it", [Buffer.from(await (await get(ann, `/files/${big.id}/content`, { range: "bytes=-5" })).arrayBuffer()).equals(long.subarray(-5)), (await get(ann, `/files/${big.id}/content`, { range: `bytes=${long.length}-` })).status], [true, 416]);

  const before = kept().length;
  const chunk = new Uint8Array(4 * 1024 * 1024);
  const flood = (many: number, broken: boolean): ReadableStream<Uint8Array> => {
    let sent = 0;
    return new ReadableStream({
      pull: (out) => {
        if (sent++ < many) out.enqueue(chunk);
        else if (broken) out.error(new Error("gone"));
        else out.close();
      },
    });
  };
  const pour = async (body: ReadableStream<Uint8Array>): Promise<number> => {
    try {
      const init = { method: "POST", headers: { authorization: `Bearer ${ann.key}` }, body, duplex: "half" };
      return (await fetch(`${root}/files?name=flood`, init as RequestInit)).status;
    } catch {
      return 0;
    }
  };
  const [over, cut] = await Promise.all([pour(flood(26, false)), pour(flood(3, true))]);
  check("one too large is refused", over === 413 || over === 0, true);
  check("one broken off is not taken", cut === 201, false);
  check("and neither leaves anything", await until(() => (kept().length === before ? true : null)), true);
  check("the server still answers", (await send(ann, "small", "ok")).status, 201);

  const ticket = (await w.call(bob, "POST", `${at}/files/${id}/ticket`, {})).body.ticket as string;
  check("a ticket opens this file for a browser, more than once", [(await get(null, `/files/${id}/content?ticket=${ticket}`)).status, (await get(null, `/files/${id}/content?ticket=${ticket}`)).status], [200, 200]);
  check("and no other file, nor anything else", [(await get(null, `/files/${big.id}/content?ticket=${ticket}`)).status, (await get(null, `/files/${id}?ticket=${ticket}`)).status, (await get(null, `/files/${id}/content`)).status], [401, 401, 401]);

  const mac = w.machine(ann, "mac");
  const tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
  tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [] });
  await tape.wait((message) => message.type === "welcome");
  const agent = (await w.call(ann, "POST", `${at}/agents`, { name: "Ada", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).body.id;
  await w.call(ann, "PATCH", `${at}/tasks/${task}`, { agentId: agent });
  tape.send({ type: "claim", id: "1", max: 1 });
  const run = (await tape.wait((message) => message.type === "claimed"))?.runs[0];
  check("an agent is told of the files", [String(run?.prompt).includes(id), String(run?.prompt).includes(picture.body.name)], [true, true]);
  const token: Person = { id: "", key: run.token };
  const own = await send(token, "report.txt", "found it");
  const told = await say(token, { text: "see", fileIds: [own.body.id] });
  check("it reads them and sends its own", [(await get(token, `/files/${id}/content`)).status, own.status, told.body.comment?.files?.[0]?.by], [200, 201, { type: "agent", id: agent }]);
  check("and removes none", (await w.call(token, "DELETE", `${at}/files/${own.body.id}`)).status, 403);
  tape.close();

  const closed = (await w.call(ann, "POST", `${at}/projects`, { name: "closed", access: "private" })).body.id;
  await w.call(ann, "PATCH", `${at}/tasks/${task}`, { projectId: closed });
  check("moved out of sight, the files go with the task", [(await get(bob, `/files/${id}`)).status, (await get(bob, `/files/${id}/content`)).status], [404, 404]);
  await w.call(ann, "PATCH", `${at}/tasks/${task}`, { projectId: null });
  check("a member does not remove another's", (await w.call(bob, "DELETE", `${at}/files/${id}`)).status, 403);
  await w.call(ann, "DELETE", `${at}/comments/${said.body.comment.id}`);
  const draft = (await send(ann, "plan.txt", "words")).body.id as string;
  const born = await w.call(ann, "POST", `${at}/tasks`, { title: "with a file", fileIds: [draft] });
  check("a new task has its files from the start", [born.status, ((await (await get(ann, `/tasks/${born.body.id}/files`)).json()) as any).files.map((one: any) => one.id)], [201, [draft]]);
  const many = async (): Promise<number> => (await w.call(ann, "GET", `${at}/tasks`)).body.tasks.length;
  const count = await many();
  check("one taken already makes no task", [refusal(await w.call(ann, "POST", `${at}/tasks`, { title: "again", fileIds: [draft] })), await many()], [[409, "file_taken"], count]);
  check("a comment deleted takes its files", (await get(ann, `/files/${id}`)).status, 404);
  check("from the disk as well", await until(() => (kept().some((name) => readFileSync(join(FILES, name)).equals(PNG)) ? null : true)), true);
  await w.call(ann, "DELETE", at, { name: "files" });
  check("and a workspace all of them", await until(() => (kept().length === 0 ? true : null)), true);
}
