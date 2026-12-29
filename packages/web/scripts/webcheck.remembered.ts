import { check, report, sleep, storage } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
import { snapshot } from "./webcheck.ws.js";
import type { StoredEvent } from "./webcheck.modules.js";
import type { MachineRecord } from "../src/wire.js";

const ACCOUNT = "http://127.0.0.1";
const LIST = `reemoat.list.${ACCOUNT}`;

/** The few calls `remembered.ts` makes of IndexedDB, over a map per database; every answer lands in a later task, as the real one's does. */
function fakeStorage(): { factory: unknown; databases: Map<string, Map<string, unknown>> } {
  const databases = new Map<string, Map<string, unknown>>();
  const request = <T>(run: () => T, before?: (made: Record<string, unknown>) => void): Record<string, unknown> => {
    const made: Record<string, unknown> = {};
    setTimeout(() => {
      made["result"] = run();
      before?.(made);
      (made["onsuccess"] as (() => void) | undefined)?.();
    }, 0);
    return made;
  };
  const factory = {
    open: (name: string) => {
      const fresh = !databases.has(name);
      return request(
        () => {
          const rows = databases.get(name) ?? new Map<string, unknown>();
          databases.set(name, rows);
          const store = {
            getAll: () => request(() => [...rows.values()].map((row) => structuredClone(row))),
            put: (row: { key: string }) => void rows.set(row.key, structuredClone(row)),
            delete: (key: string) => void rows.delete(key),
          };
          return { transaction: () => ({ objectStore: () => store }), createObjectStore: () => {}, close: () => {} };
        },
        (made) => {
          if (fresh) (made["onupgradeneeded"] as (() => void) | undefined)?.();
        },
      );
    },
    deleteDatabase: (name: string) => request(() => void databases.delete(name)),
  };
  return { factory, databases };
}

const said = (seq: number, text = `#${seq} `): StoredEvent => ({ seq, ts: seq, event: { type: "text", role: "agent", thought: false, text } });
const record = {
  id: "m_kept",
  name: "studio",
  relayUrl: "wss://cp.example/relay",
  relayOnline: true,
  enrolled: true,
  owned: true,
  scopes: ["session:read", "session:write"],
  key: "A".repeat(43),
} as unknown as MachineRecord;
const running = {
  ...snapshot,
  id: "s_kept",
  title: "Build the parser",
  nickname: "vega",
  status: "blocked",
  turn: 3,
  turnStartedAt: 5,
  lastSeq: 40,
  pendingPermissions: [{ permissionId: "p1" }],
  agentConfig: { modes: null, options: [] },
} as never;

process.stdout.write("\nwhat a launch draws before anything answers\n");
{
  const kept = await import("../src/remembered.js");
  const now = Date.now();

  const row = kept.lastingRow(running);
  check(
    "a kept row is who it was, never what it was doing",
    [row.title, row.nickname, row.status, row.turn, row.turnStartedAt, row.pendingPermissions, "agentConfig" in row],
    ["Build the parser", "vega", "idle", null, null, [], false],
  );
  check("one that had ended still has", kept.lastingRow({ ...(running as object), status: "exited" } as never).status, "exited");
  check("the key the server named is not kept: the one this device holds is the only one it dials by", "key" in kept.lastingMachine(record), false);

  const machines = [{ record: kept.lastingMachine(record), roots: ["/Users/me"], rows: [{ snapshot: row, daemonNow: 9, fetchedAt: now }] }];
  storage.set("reemoat.list.somebody-else", "theirs");
  kept.writeList(ACCOUNT, machines, now);
  check("the list reads back as it was written", kept.readList(ACCOUNT, now + 1), machines);
  check("for thirty days", [kept.readList(ACCOUNT, now + kept.REMEMBER_FOR_MS), storage.has(LIST)], [null, false]);
  const unread = (raw: string): unknown[] => {
    storage.set(LIST, raw);
    return [kept.readList(ACCOUNT, now), storage.has(LIST)];
  };
  check("another version, another shape and a torn write are nothing kept, and are deleted", [unread(`{"v":2,"savedAt":${now},"machines":[]}`), unread("[]"), unread('{"v":1,')], [
    [null, false],
    [null, false],
    [null, false],
  ]);
  storage.set(LIST, JSON.stringify({ v: 1, savedAt: now, machines: [{ record: { id: 7 } }, { ...machines[0], rows: [{ snapshot: { id: "s_x" } }, machines[0]!.rows[0]] }] }));
  check("a row or a machine that is not one costs only itself", kept.readList(ACCOUNT, now), machines);
  check("and nobody else's list is touched by any of it", storage.get("reemoat.list.somebody-else"), "theirs");

  const held = (events: StoredEvent[], clearedAt: number | null = null, loadedFrom = 1) => ({ events, gaps: [], heldBytes: 0, loadedFrom, daemonFirstSeq: 1, clearedAt });
  const long = Array.from({ length: 6_000 }, (_, i) => said(i + 1));
  const part = kept.keptPart(held(long), () => 100);
  check("a long conversation keeps its newest, and says where they begin", [part?.events.length, part?.loadedFrom, part?.events.at(-1)?.seq], [4_000, 2_001, 6_000]);
  check("a heavy one keeps what fits", kept.keptPart(held(long), () => kept.KEPT_CHARS / 10)?.events.length, 10);
  check("one event past the bound by itself is still a conversation", kept.keptPart(held([said(1)]), () => kept.KEPT_CHARS * 2)?.events.length, 1);
  check("nothing from before a /clear", kept.keptPart(held(long, 5_990), () => 1)?.events[0]?.seq, 5_990);
  check("a whole short one keeps its floor", kept.keptPart(held([said(7), said(8)], null, 5), () => 1)?.loadedFrom, 5);
  check("and none is none", kept.keptPart(held([]), () => 1), null);
  storage.delete("reemoat.list.somebody-else");
}

{
  const kept = await import("../src/remembered.js");
  const cp = await import("../src/cp.js");
  const { store } = await import("../src/store.js");
  const { sessionLists } = await import("../src/store.js");
  const page = window as unknown as Record<string, unknown>;
  const internals = store as unknown as {
    stopPolling(): void;
    connections: Map<string, unknown>;
    daemons: Map<string, unknown>;
    rows: Map<string, unknown>;
    listed: Set<string>;
    transcripts: Map<string, { events: StoredEvent[] }>;
    standing: Map<string, unknown>;
    streams: Map<string, unknown>;
    streamOrder: string[];
    registryKnown: boolean;
    recalling: Promise<void> | null;
    epoch: number;
    refreshMachineSessions(connection: unknown, epoch: number): Promise<void>;
    remember(): void;
    rememberTimer: unknown;
    listMachines(epoch: number): Promise<void>;
    restartTranscript(key: string, from: number, until: "page" | "replay"): void;
    publish(): void;
  };
  const { factory, databases } = fakeStorage();
  const now = Date.now();
  const key = "m_kept/s_kept" as never;
  const ref = { machineId: "m_kept", sessionId: "s_kept" } as never;
  const realFetch = globalThis.fetch;
  let lose = (): void => {};
  const listing = new Promise<Response>((_, reject) => (lose = () => reject(new TypeError("fetch failed"))));
  globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
    if (String(input) === "/v1/machines") return listing;
    throw new TypeError("fetch failed");
  }) as typeof fetch;

  const heldBefore = { connections: new Map(internals.connections), rows: new Map(internals.rows), listed: new Set(internals.listed), registryKnown: internals.registryKnown };
  internals.connections.clear();
  internals.rows.clear();
  internals.listed.clear();
  internals.transcripts.clear();
  internals.streamOrder = [];
  internals.registryKnown = false;
  page["indexedDB"] = factory;
  try {
    kept.writeList(ACCOUNT, [{ record: kept.lastingMachine(record), roots: [], rows: [{ snapshot: kept.lastingRow(running), daemonNow: now, fetchedAt: now }] }], now);
    await kept.keepConversations(ACCOUNT, [
      { key, savedAt: now, events: [said(39), said(40)], gaps: [], heldBytes: 2, loadedFrom: 39, daemonFirstSeq: 1, clearedAt: null },
      { key: "m_kept/s_gone" as never, savedAt: now, events: [said(1)], gaps: [], heldBytes: 1, loadedFrom: 1, daemonFirstSeq: 1, clearedAt: null },
    ]);
    const names = (): string[] => [...(databases.get(`reemoat.kept.${ACCOUNT}`)?.keys() ?? [])].sort();
    await kept.keepConversations(
      ACCOUNT,
      Array.from({ length: 13 }, (_, i) => ({ key: `m_kept/s_old${String(i)}` as never, savedAt: now - 1_000 - i, events: [said(1)], gaps: [], heldBytes: 1, loadedFrom: 1, daemonFirstSeq: 1, clearedAt: null })),
    );
    check("twelve conversations are kept, the newest", [names().length, names().includes(key), names().includes("m_kept/s_old12")], [kept.MAX_KEPT_CONVERSATIONS, true, false]);

    // Q3.767: nothing has answered, and nothing will until this check says so.
    cp.setSession("rs_kept");
    const started = store.bootstrap();
    await Promise.resolve();
    await Promise.resolve();
    const first = store.getSnapshot();
    check(
      "the machines and the rows are drawn in the first commit, with the listing still out",
      [first.machines.map((machine) => machine.name), first.sessions.map((row) => row.snapshot.title), first.registry],
      [["studio"], ["Build the parser"], "unknown"],
    );
    check("as an earlier sitting's: no machine counts as read, and nothing as waiting on anybody", [first.listed.size, sessionLists(first).blocked.length], [0, 0]);
    store.openSession(ref);
    check("a conversation opened at once waits for its kept copy rather than for its machine", [internals.streams.has(key), store.getSnapshot().transcripts.has(key)], [false, false]);
    await internals.recalling;
    check("which is on screen before the server has said anything", store.getSnapshot().transcripts.get(key)?.events.map((stored) => stored.seq), [39, 40]);
    check("and is then dialled from where it ends", (internals.streams.get(key) as { status(): { lastAppliedSeq: number } } | undefined)?.status().lastAppliedSeq, 40);
    await sleep(20);
    check("one whose row is gone goes with it", names().includes("m_kept/s_gone"), false);

    lose();
    await started;
    internals.stopPolling();
    check("a server that never answers takes nothing back", [store.getSnapshot().sessions.length, store.getSnapshot().cpError !== null], [1, true]);

    // A daemon whose log is shorter than the one remembered, a database restored from a copy say: its answer still wins.
    const connection = internals.connections.get("m_kept");
    internals.daemons.set("m_kept", {
      listSessions: async () => ({ sessions: [{ ...(running as object), status: "running", lastSeq: 12 }], total: 1, truncated: false, now, instanceId: "i_new" }),
      roots: async () => ({ roots: ["/Users/me"] }),
      plugins: async () => ({ plugins: [] }),
      events: async () => ({ events: [], firstSeq: 1 }),
      commands: async () => ({ revision: 0, commands: [], dropped: 0 }),
    });
    await internals.refreshMachineSessions(connection, internals.epoch);
    check(
      "the first answer outranks what was remembered, whatever its log's length",
      [store.getSnapshot().sessions.map((row) => [row.snapshot.status, row.snapshot.lastSeq]), store.getSnapshot().listed.has("m_kept" as never)],
      [[["running", 12]], true],
    );

    // Sixty of more: the cut list never names what it left out, and a row that is only remembered has nobody else to end it.
    const past = { machineId: "m_kept", sessionId: "s_past" } as never;
    internals.rows.set("m_kept/s_past", { key: "m_kept/s_past", ref: past, machineName: "studio", snapshot: { ...(running as object), id: "s_past" }, daemonNow: now, fetchedAt: now });
    const full = internals.daemons.get("m_kept") as { listSessions(): Promise<object> };
    const whole = full.listSessions;
    full.listSessions = async () => ({ ...(await whole()), truncated: true });
    await internals.refreshMachineSessions(connection, internals.epoch);
    check("a row only remembered goes with the first listing that does not hold it, a cut one included", [...internals.rows.keys()], ["m_kept/s_kept"]);
    full.listSessions = whole;

    // A gap too long to replay: the page that closes it is a round trip away.
    internals.restartTranscript(key, 5_000, "replay");
    internals.publish();
    store.getSnapshot();
    store.onStatus(ref, { phase: "live", lastAppliedSeq: 5_000, instanceId: "i_new", error: null, downSince: null } as never);
    check("a conversation begun again is drawn as it stood, with the new life's own stream", [store.getSnapshot().transcripts.get(key)?.events.length, store.getSnapshot().transcripts.get(key)?.stream?.phase], [2, "live"]);
    store.onEvents(ref, [said(5_000), said(5_001)]);
    check("until what replaces it is here", store.getSnapshot().transcripts.get(key)?.events.map((stored) => stored.seq), [5_000, 5_001]);

    // The same, where the page is what is waited for and does not come: nothing may leave the old one standing over a live stream.
    const reader = internals.daemons.get("m_kept") as { events(): Promise<object> };
    const pages = reader.events;
    reader.events = async () => Promise.reject(new TypeError("fetch failed"));
    internals.restartTranscript(key, 9_000, "page");
    await store.loadAll(ref);
    internals.publish();
    check("a page that does not come leaves it standing while there is nothing else to draw", store.getSnapshot().transcripts.get(key)?.events.length, 2);
    store.onEvents(ref, [said(9_000), said(9_001)]);
    check("and the stream's first events take its place", store.getSnapshot().transcripts.get(key)?.events.map((stored) => stored.seq), [9_000, 9_001]);
    reader.events = pages;

    internals.registryKnown = true;
    internals.remember();
    await sleep(20);
    const written = databases.get(`reemoat.kept.${ACCOUNT}`)?.get(key) as { events: StoredEvent[] } | undefined;
    check("and what is on screen now is what the next launch is given", written?.events.map((stored) => stored.seq), [9_000, 9_001]);
    report("with nothing in either store that signs anybody in", !/rs_kept/.test([...storage.entries()].filter(([name]) => name !== "reemoat.credential").join() + JSON.stringify([...(databases.values() ?? [])].map((rows) => [...rows.values()]))), "no credential");

    // Kept from this device on another one: the machine leaves the listing, and what this device held of it leaves with it (Q1.665).
    globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
      if (String(input) === "/v1/machines") {
        return new Response(JSON.stringify({ machines: [], hidden: [{ id: "m_kept", name: "studio", lastSeenAt: null }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const lasting = [...internals.connections.values()].map((one) => (one as { state(): { id: string } }).state().id);
    const { rememberConfig, rememberedConfig } = await import("../src/configMemory.js");
    const controls = { modes: null, options: [{ id: "model", name: "Model", category: "model", current: "a", choices: [{ value: "a", name: "A" }] }] };
    for (const one of ["m_kept/s_kept", "m_other/s_kept"]) rememberConfig(one as never, controls as never);
    internals.rememberTimer = null;
    await internals.listMachines(internals.epoch);
    check(
      "a machine this device is no longer shown is gone from the screen, and named as one it is kept from",
      [lasting.includes("m_kept"), store.getSnapshot().machines.length, store.getSnapshot().sessions.length, store.getSnapshot().hidden.map((one) => one.name)],
      [true, 0, 0, ["studio"]],
    );
    check("with its conversations' controls, and no other machine's", ["m_kept/s_kept", "m_other/s_kept"].map((one) => rememberedConfig(one as never) === undefined), [true, false]);
    check("the list on disk is due to be written though no machine is left to list", internals.rememberTimer !== null, true);
    internals.remember();
    await sleep(20);
    check("and holds neither it nor its conversation", [(storage.get(LIST) ?? "").includes("m_kept"), names().includes(key)], [false, false]);

    kept.writeList(ACCOUNT, [{ record: kept.lastingMachine(record), roots: [], rows: [] }], now);
    await kept.keepConversations(ACCOUNT, [{ key, savedAt: now, events: [said(1)], gaps: [], heldBytes: 1, loadedFrom: 1, daemonFirstSeq: 1, clearedAt: null }]);
    store.handleSignedOut("session_revoked" as never);
    await sleep(20);
    check("a sign-in ended by anybody takes both with it", [storage.has(LIST), databases.has(`reemoat.kept.${ACCOUNT}`)], [false, false]);
    internals.remember();
    await sleep(20);
    check("and nothing late writes them back", [storage.has(LIST), databases.has(`reemoat.kept.${ACCOUNT}`)], [false, false]);
  } finally {
    for (const name of [...internals.streams.keys()]) (internals.streams.get(name) as { stop(): void }).stop();
    internals.streams.clear();
    internals.streamOrder = [];
    internals.stopPolling();
    delete page["indexedDB"];
    internals.connections = heldBefore.connections;
    internals.rows = heldBefore.rows;
    internals.listed = heldBefore.listed;
    internals.registryKnown = heldBefore.registryKnown;
    globalThis.fetch = realFetch;
    cp.clearSession();
  }

  {
    const { chunk, warm } = await import("../src/ui/chunk.js");
    const Blank = (): null => null;
    /** What React does with a lazy screen in the render that asks for it: the screen, or the wait it throws. */
    const drawn = (one: { Screen: unknown }): unknown => {
      const lazy = one.Screen as { _init: (payload: unknown) => unknown; _payload: unknown };
      try {
        return lazy._init(lazy._payload);
      } catch (thrown) {
        return thrown instanceof Promise ? "waits" : thrown;
      }
    };
    let fetched = 0;
    const cold = chunk(async () => (fetched++, Blank));
    check("a screen nobody has fetched is waited for", [drawn(cold), fetched], ["waits", 1]);
    const held = chunk(async () => (fetched++, Blank));
    await held.load();
    await held.load();
    check("one already here is drawn by the render that asks, and is fetched once", [drawn(held) === Blank, fetched], [true, 2]);
    let tries = 0;
    const flaky = chunk(async () => {
      tries += 1;
      if (tries === 1) throw new Error("offline");
      return Blank;
    });
    await warm([flaky]);
    await flaky.load();
    check("a fetch that failed ahead of time costs the press nothing", [tries, drawn(flaky) === Blank], [2, true]);
    const app = stripComments(srcFile("App.tsx"));
    check(
      "every screen of the app is one, warmed once somebody is in, and a launch into a conversation draws it in its first commit",
      [
        /\blazy\(/.test(app),
        (app.match(/= chunk\(async/g) ?? []).length,
        /if \(inside\) warmScreens\(\);/.test(app),
        /await Promise\.all\(\[sessionChunk\.load\(\), store\.recalled\(\)\]\);/.test(app),
        /Promise\.race\(\[openingScreen\(\), new Promise\(\(resolve\) => setTimeout\(resolve, OPENING_PATIENCE_MS\)\)\]\)\.then\(draw, draw\);/.test(stripComments(srcFile("main.tsx"))),
      ],
      [false, 8, true, true, true],
    );
  }

  const src = stripComments(srcFile("store.ts"));
  check(
    "every door out of an account forgets what it kept, before the page it leaves is gone",
    [
      /await cp\.logout\(\);\s*forgetAllConfig\(\);\s*await this\.forgetKept\(\);/.test(src),
      /async forgetAccount\(\): Promise<void> \{\s*await this\.forgetKept\(\);/.test(src),
      /async deleteAccount\([^)]*\): Promise<void> \{\s*await cp\.deleteAccount\(current\);\s*await this\.signOut\(\);/.test(src),
      /noteAway\(\): void \{\s*this\.disarmHold\(\);\s*this\.remember\(\);/.test(src),
    ],
    [true, true, true, true],
  );
  check(
    "and a row from an earlier sitting keeps its dot's slot empty until its machine answers",
    /state\.listed\.has\(row\.ref\.machineId\) \? <StatusDot session=\{row\.snapshot\} \/> : <span className="h-2\.5 w-2\.5 shrink-0" \/>/.test(stripComments(srcFile("ui/SessionBrowser.tsx"))),
    true,
  );
}
