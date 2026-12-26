import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { fakeRuntime } from "../../../scripts/fakecli.runtime.js";
import { tmp } from "../../../scripts/tmp.js";
import { SignedTokenVerifier } from "../../../src/auth.js";
import { MemoryEventStore } from "../../../src/events.js";
import { PeerHub } from "../../../src/peers/hub.js";
import { ServerPeers } from "../../../src/peers/server.js";
import { SessionRegistry } from "../../../src/registry.js";
import { createApp } from "../../../src/server.js";
import { openStores } from "../../../src/store/sqlite.js";
import { Folders } from "../../../src/team/folders.js";
import { TeamLink } from "../../../src/team/link.js";
import { TeamRunner } from "../../../src/team/runner.js";
import { activeSigningKeys } from "../../control-plane/src/keys.js";
import { check, portOf, until, world, type Machine, type World } from "./teamcheck.world.js";

const SECRET = "x-reemoat-peer-secret";

/** Agents of one owner's machines writing to each other by way of the server, and nobody else's. */
export async function peers(_: World): Promise<void> {
  const w = await world();
  const closers: (() => Promise<void>)[] = [];
  const daemon = async (machine: Machine, nickname: string) => {
    const registry = new SessionRegistry(new MemoryEventStore(), null, { worktreeRoot: tmp("p-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, fakeRuntime(), null);
    const stores = openStores({ path: ":memory:", instanceId: `i_${nickname}` });
    let local = false;
    const net = ServerPeers.create({ url: w.url, key: machine.key, everyMs: 200, localOnly: () => local, onWarning: () => {} });
    const hub = new PeerHub({ registry, enabled: true, machineId: machine.id, network: net, outbox: stores.peerOutbox, seen: stores.peerSeen, policy: stores.machineSettings });
    const verifier = new SignedTokenVerifier({ identity: { machineId: machine.id, issuer: "teamcheck", keys: activeSigningKeys(w.db).map((one) => ({ kid: one.kid, jwk: one.jwk })) } });
    const { app } = createApp({ registry, verifier, instanceId: "i_p", startedAt: Date.now(), roots: ["/"], peers: { hub, links: stores.peerLinks }, serverPeers: net });
    const server = await new Promise<ReturnType<typeof serve>>((resolve) => {
      const started = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(started));
    });
    const link = TeamLink.start({ url: w.url, key: machine.key, version: "0", local: { host: "127.0.0.1", port: portOf(server) }, peers: net, localOnly: () => local, reconnectMinMs: 50, runner: new TeamRunner({ registry, folders: Folders.open({ root: tmp("p-copies-") }) }) });
    await until(() => link.connected);
    const session = await registry.create({ agent: "claude", cwd: tmp("p-cwd-"), nickname });
    closers.push(async () => {
      await link.close();
      net.close();
      hub.close();
      await Promise.all(registry.list().map((one) => registry.stop(one.id)));
      (server as Server).closeAllConnections();
      server.close();
    });
    return { registry, hub, net, link, session, machine, port: portOf(server), keep: (on: boolean) => ((local = on), link.reconsider()) };
  };
  try {
    const ann = w.person("ann-pe");
    const bob = w.person("bob-pe");
    const a = await daemon(w.machine(ann, "a"), "alpha");
    const b = await daemon(w.machine(ann, "b"), "beta");
    const c = await daemon(w.machine(bob, "c"), "gamma");
    const ref = (one: typeof a, name: string): string => `${name} [${one.machine.id}/${one.session.id}]`;
    check("each knows its owner's other machines, and no more", [await until(() => (a.net.links().length === 1 ? a.net.links()[0]!.targetMachineId : null)), (await until(() => b.net.links()[0]?.targetMachineId)) ?? null, c.net.links()], [b.machine.id, a.machine.id, []]);
    check("agents of both are in the list by their names, nobody else's", [(await a.hub.list(a.session.id)).agents.map((one) => one.name), (await c.hub.list(c.session.id)).agents.map((one) => one.name)], [["alpha", "beta"], ["gamma"]]);
    const sent = await a.hub.send(a.session.id, { to: "beta", message: "PELICAN from alpha", notify: false });
    check("a word reaches it and wakes it", [sent.ok, (await until(() => b.session.peerTurnsSinceHuman > 0)) !== null], [true, true]);
    check("and one comes back", [(await b.hub.send(b.session.id, { to: ref(a, "alpha"), message: "HERON", notify: false })).ok, (await until(() => a.session.peerTurnsSinceHuman > 0)) !== null], [true, true]);
    check("another owner's agent is not found", (await a.hub.send(a.session.id, { to: ref(c, "gamma"), message: "hello?", notify: false })).ok, false);

    const raw = async (who: Machine | null, method: string, path: string, body?: string): Promise<number> =>
      (await fetch(`${w.url}/team/v1/machine/peers${path}`, { method, headers: { ...(who === null ? {} : { authorization: `Bearer ${who.key}` }), "content-type": "application/json" }, ...(body === undefined ? {} : { body }) })).status;
    check("without a machine's key there is nothing", [await raw(null, "GET", ""), await raw({ key: ann.key } as Machine, "GET", "")].every((status) => status === 401 || status === 404), true);
    check("nor of another owner's machine, nor one's own, nor another route", [await raw(c.machine, "GET", `/${b.machine.id}/agents`), await raw(a.machine, "GET", `/${c.machine.id}/agents`), await raw(a.machine, "GET", `/${a.machine.id}/agents`), await raw(a.machine, "GET", `/${b.machine.id}/tasks`), await raw(a.machine, "GET", `/${b.machine.id}/agents/../../sessions`), await raw(a.machine, "DELETE", `/${b.machine.id}/agents`)], [404, 404, 404, 404, 404, 404]);
    check("too long a word is refused", await raw(a.machine, "POST", `/${b.machine.id}/messages`, "x".repeat(1024 * 1024 + 1)), 413);
    const direct = async (path: string, headers: Record<string, string>): Promise<number> => (await fetch(`http://127.0.0.1:${b.port}${path}`, { headers })).status;
    check("another program on that computer cannot pretend to be the server", [await direct("/peer/agents", { "x-reemoat-peer": a.machine.id, [SECRET]: "A".repeat(43) }), await direct("/peer/agents", { "x-reemoat-peer": a.machine.id }), await direct("/sessions", { "x-reemoat-peer": a.machine.id, [SECRET]: "A".repeat(43) })], [401, 401, 401]);
    let seen: Record<string, unknown> | null = null;
    const token = await w.machineToken(ann, b.machine);
    const through = await w.call(ann, "GET", `/machines/${b.machine.id}/live/sessions`, undefined, { "x-reemoat-machine-token": token, "x-reemoat-peer": a.machine.id, [SECRET]: "guess" });
    seen = through.body;
    check("a person's own way there carries no such mark", [through.status, JSON.stringify(seen).includes("sessions")], [200, true]);

    b.hub.setPolicy({ isolated: true, at: 1 });
    check("kept apart by its owner, it does not answer", await raw(a.machine, "GET", `/${b.machine.id}/agents`), 403);
    b.hub.setPolicy({ isolated: false, at: 2 });
    check("let back, it does", await raw(a.machine, "GET", `/${b.machine.id}/agents`), 200);
    b.keep(true);
    await until(() => !b.link.connected);
    const waits = await a.hub.send(a.session.id, { to: ref(b, "beta"), message: "while you were away", notify: false });
    check("kept to its own computer it is away, and a word to it waits", [await until(async () => ((await raw(a.machine, "GET", `/${b.machine.id}/agents`)) === 503 ? 503 : null)), waits.ok, b.net.links()], [503, true, []]);
    b.keep(false);
    await until(() => b.link.connected);
    const run = await a.registry.create({ agent: "claude", cwd: tmp("p-run-"), teamRun: true });
    check("a run of a workspace writes to none of them and is seen by none", [(await a.hub.send(run.id, { to: ref(b, "beta"), message: "x", notify: false })).ok, a.hub.localRows().some((row) => row.ref.includes(run.id))], [false, false]);
    const many = await Promise.all(Array.from({ length: 70 }, () => raw(a.machine, "GET", `/${b.machine.id}/agents`)));
    check("so many a minute and no more", [many.includes(429), many.includes(200)], [true, true]);

    // One key, one task.
    const ws = (await w.call(ann, "POST", "/workspaces", { name: "keys" })).body.id as string;
    const other = (await w.call(ann, "POST", "/workspaces", { name: "keys2" })).body.id as string;
    const make = (where: string, key: string, title: string): Promise<any> => w.call(ann, "POST", `/workspaces/${where}/tasks`, { title }, { "idempotency-key": key });
    const both = await Promise.all([make(ws, "k1", "one"), make(ws, "k1", "one")]);
    const ids = new Set(both.map((one) => one.body.id ?? one.body.task?.id));
    check("a task sent twice at once under one key is one", [ids.size, both.map((one) => one.status).sort(), (await w.call(ann, "GET", `/workspaces/${ws}/tasks`)).body.tasks.length], [1, [200, 201], 1]);
    check("the key is that workspace's alone", (await make(other, "k1", "one")).status, 201);
  } finally {
    for (const close of closers) await close();
    await w.close();
  }
}
