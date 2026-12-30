import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { WebSocketServer } from "ws";
import { Tape, check, createServer, portOf, sleep, until, type World } from "./teamcheck.world.js";

const BIG = 24 * 1024 * 1024;
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export async function live(w: World): Promise<void> {
  const ann = w.person("ann-l");
  const bob = w.person("bob-l");
  const mac = w.machine(ann, "mac");

  // The daemon as it is shipped: its own auth decides on the token the server put there.
  const daemon = await w.daemon(mac);
  const token = await w.machineToken(ann, mac);
  const at = `/machines/${mac.id}/live`;
  const asOwner = (path: string, headers: Record<string, string> = {}): ReturnType<World["call"]> => w.call(ann, "GET", `${at}${path}`, undefined, { "x-reemoat-machine-token": token, ...headers });
  const direct = await fetch(`http://127.0.0.1:${daemon.localPort}/sessions`, { headers: { authorization: `Bearer ${token}` } });
  const through = await asOwner("/sessions");
  // `now` is the daemon's clock at each answer.
  const timeless = (body: any): unknown => ({ ...body, now: null });
  check("the machine's own API answers the same through the server", [through.status, timeless(through.body)], [direct.status, timeless(await direct.json())]);
  check("a bad machine token is refused by the machine", (await asOwner("/sessions", { "x-reemoat-machine-token": "nope" })).status, 401);
  check("a stranger gets nothing, with the right machine token or without", [(await w.call(bob, "GET", `${at}/sessions`, undefined, { "x-reemoat-machine-token": token })).status, (await w.call(bob, "GET", `${at}/sessions`)).status], [404, 404]);
  const copied = await w.daemon(mac);
  check("a second daemon with the same key takes the link, and the first does not take it back", [(await until(() => !daemon.link.connected)) !== null, await sleep(1_000).then(() => [daemon.link.connected, copied.link.connected])], [true, [false, true]]);
  await copied.close();
  await daemon.close();
  const offline = await asOwner("/sessions");
  check("a machine that is away is said to be away", [offline.status, offline.body.error?.code], [503, "machine_offline"]);

  // A loopback that reports exactly what reached it.
  const bytes = randomBytes(BIG);
  let written = 0;
  const local = createServer((request: IncomingMessage, response) => {
    const url = new URL(request.url ?? "/", "http://local");
    if (url.pathname === "/big") return void response.end(bytes);
    if (url.pathname === "/flood") {
      const chunk = Buffer.alloc(64 * 1024);
      const pump = (): void => {
        while (!response.destroyed && response.write(chunk)) written += chunk.length;
        response.once("drain", pump);
      };
      return pump();
    }
    const parts: Buffer[] = [];
    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ method: request.method, path: request.url, headers: request.headers, length: Buffer.concat(parts).length, sha: sha(Buffer.concat(parts)) }));
    });
  });
  const sockets = new WebSocketServer({ server: local });
  let gone = 0;
  sockets.on("connection", (socket, request) => {
    socket.send(JSON.stringify({ type: "hello", path: request.url, authorization: request.headers.authorization ?? null }));
    socket.on("message", (data: Buffer) => socket.send(data.toString()));
    socket.on("close", () => (gone += 1));
  });
  await new Promise<void>((resolve) => local.listen(0, "127.0.0.1", resolve));
  const stub = w.machine(ann, "stub");
  const second = await w.daemon(stub, { localPort: portOf(local) });
  const base = `${w.url}/team/v1/machines/${stub.id}/live`;
  const headers = { authorization: `Bearer ${ann.key}`, "x-reemoat-machine-token": "the-machine-token" };

  const echoed: any = await (await fetch(`${base}/a/b%20c?x=1&y=%2F`, { method: "PUT", headers: { ...headers, "x-kept": "yes" }, body: bytes })).json();
  check("method, path and query arrive as they were sent", [echoed.method, echoed.path], ["PUT", "/a/b%20c?x=1&y=%2F"]);
  check("24 MiB up arrive whole", [echoed.length, echoed.sha], [BIG, sha(bytes)]);
  check("the machine sees its own token, never the person's", [echoed.headers.authorization, echoed.headers["x-kept"], echoed.headers["x-reemoat-machine-token"] ?? null], ["Bearer the-machine-token", "yes", null]);
  check("and the person's key is nowhere in the request", JSON.stringify(echoed).includes(ann.key), false);
  const down = new Uint8Array(await (await fetch(`${base}/big`, { headers })).arrayBuffer());
  check("24 MiB down arrive whole", [down.length, sha(down)], [BIG, sha(bytes)]);
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) => fetch(`${base}/n${i}`, { headers }).then((response) => response.json() as Promise<any>)));
  check("thirty requests at once do not mix", many.map((one) => one.path), Array.from({ length: 30 }, (_, i) => `/n${i}`));

  // Nobody reads: the machine must stop writing rather than fill the server's memory.
  const stop = new AbortController();
  const flood = await fetch(`${base}/flood`, { headers, signal: stop.signal });
  await until(async () => {
    const before = written;
    await new Promise((resolve) => setTimeout(resolve, 400));
    return written === before;
  });
  check("an unread answer stops the machine writing", [flood.status, written < 48 * 1024 * 1024], [200, true]);
  stop.abort();
  check("others are served meanwhile", ((await (await fetch(`${base}/still`, { headers })).json()) as any).path, "/still");

  // WebSocket, by ticket.
  const ticket = async (path: string): Promise<string> => (await w.call(ann, "POST", `/machines/${stub.id}/tickets`, { machineToken: "the-machine-token", path })).body.ticket as string;
  const held = await ticket("/s/1/stream");
  const tape = await Tape.open(`${base}/s/1/stream?after=5&ticket=${held}`);
  const hello = await tape.wait((one) => one.type === "hello");
  check("a socket opens on the machine, the ticket left behind and the machine's token along", [tape.status, String(hello?.path).startsWith("/s/1/stream?after=5"), String(hello?.path).includes(held), JSON.stringify(hello).includes("the-machine-token")], [101, true, false, true]);
  tape.send({ type: "echo", n: 1 });
  check("and carries both ways", (await tape.wait((one) => one.type === "echo"))?.n, 1);
  check("the ticket is spent", (await Tape.open(`${base}/s/1/stream?ticket=${held}`)).status, 401);
  check("a ticket opens only its own path", (await Tape.open(`${base}/s/2/stream?ticket=${await ticket("/s/1/stream")}`)).status, 401);
  check("no ticket, no socket", (await Tape.open(`${base}/s/1/stream`)).status, 401);
  tape.close();
  check("closing here closes there", (await until(() => gone === 1)) !== null, true);

  const cut = await Tape.open(`${base}/s/1/stream?ticket=${await ticket("/s/1/stream")}`);
  second.wire.cut();
  check("a cut wire ends the person's socket too", (await until(() => cut.closed !== null)) !== null, true);
  second.wire.mend();
  check("and the next request works once the machine is back", (await until(async () => ((await fetch(`${base}/again`, { headers })).status === 200 ? 200 : null))) ?? 0, 200);
  await second.close();
  local.closeAllConnections();
  local.close();

  // A machine renamed and put away.
  const mover = w.person("mover");
  const other = w.person("mover-b");
  const rig = w.machine(mover, "rig");
  const rigged = await w.daemon(rig);
  try {
    const { w: room, agent } = await w.desk(mover, rig);
    const list = async (): Promise<any[]> => (await w.call(mover, "GET", `/workspaces/${room}/machines`)).body.machines;
    const at = `/machines/${rig.id}`;
    check("a machine is another's to touch by no means", [(await w.call(other, "PATCH", at, { name: "x" })).status, (await w.call(other, "DELETE", at)).status], [404, 404]);
    check("its owner names it anew, at once", [(await w.call(mover, "PATCH", at, { name: " rig-two " })).status, (await list()).map((one) => one.name)], [200, ["rig-two"]]);
    check("but not nothing", (await w.call(mover, "PATCH", at, { name: "  " })).status, 400);
    rigged.wire.cut();
    check("put away, it is on no list, once", [(await w.call(mover, "DELETE", at)).status, await list(), (await w.call(mover, "DELETE", at)).status], [204, [], 404]);
    check("no agent is made on it", (await w.call(mover, "POST", `/workspaces/${room}/agents`, { name: "Late", machineId: rig.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: "/tmp/x" })).status >= 400, true);
    check("the agent that lives there is still named", (await w.call(mover, "GET", `/workspaces/${room}/agents`)).body.agents.some((one: any) => one.id === agent), true);
    rigged.wire.mend();
    check("linking again by itself does not bring it back", (await until(async () => (await list()).length === 1, 4_000)) === true, false);
  } finally {
    await rigged.close();
  }
}
