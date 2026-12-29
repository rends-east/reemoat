import { readFileSync } from "node:fs";
import { check, fetchChannel, report, sleep } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";
import {
  attachWithin,
  attaches,
  events,
  forgotten,
  suspected,
  hello,
  newStream,
  nextAttach,
  recorder,
} from "./webcheck.ws.js";

const { CLOSE_REDIAL } = await import("../src/e2ee.js");

/** A socket live for five seconds, without the five seconds: the stream reads the monotonic clock, and this moves it for one step. */
async function aged<T>(run: () => Promise<T>): Promise<T> {
  const real = performance.now.bind(performance);
  performance.now = () => real() + 6_000;
  try {
    return await run();
  } finally {
    performance.now = real;
  }
}

process.stdout.write("\nthe cursor across a rotation\n");
{
  attaches.length = 0;
  const rec = recorder();
  const stream = newStream(rec.sink, 0);
  stream.start();

  const first = await nextAttach(1);
  check("the first socket attaches from the cursor it was given", first.since, 0);
  hello(first, 0);
  events(first, 1, 5);
  await sleep(50);
  check("events arrive once", rec.seqs, [1, 2, 3, 4, 5]);
  check("and the cursor follows them", stream.cursor, 5);

  // The old socket keeps delivering during the handshake, so the replacement's `hello` must not rewind the cursor.
  (stream as unknown as { rotate: () => Promise<void> }).rotate();
  const second = await nextAttach(2);
  check("the replacement attaches from the live cursor", second.since, 5);

  events(first, 6, 8);
  await sleep(30);
  check("the old socket keeps delivering during the handshake", stream.cursor, 8);

  hello(second, 5);
  events(second, 6, 10);
  await sleep(50);

  check("nothing is delivered twice across the rotation", rec.seqs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  check("and the cursor never went backwards", stream.cursor, 10);
  report("no gap was invented", rec.gaps.length === 0, `${rec.gaps.length} gap(s)`);
  stream.stop();
}

// A primary dying mid-handshake must still release `successor`, or every later rotation is silently skipped.

process.stdout.write("\na rotation the primary died underneath\n");
{
  attaches.length = 0;
  const rec = recorder();
  const stream = newStream(rec.sink, 0);
  const rotate = (): void => void (stream as unknown as { rotate: () => Promise<void> }).rotate();
  stream.start();

  const first = await nextAttach(1);
  hello(first, 0);
  events(first, 1, 3);
  await sleep(40);

  rotate();
  const orphan = await nextAttach(2);

  first.terminate();
  const third = await attachWithin(3, 3_000);
  report("the stream still comes back", third !== null, `${attaches.length} socket(s) opened`);
  if (third !== null) {
    hello(third, 3);
    await sleep(40);
    report("and the orphaned replacement was closed rather than left attached", orphan.closed, `closed: ${orphan.closed}`);

    rotate();
    const fourth = await attachWithin(4, 1_000);
    report(
      "a later rotation still happens, so the successor slot was given back",
      fourth !== null,
      `${attaches.length} socket(s) opened`,
    );
    check("and it asks from the live cursor", fourth?.since, 3);
  }
  stream.stop();
}

process.stdout.write("\nreplay across a reconnect\n");
{
  attaches.length = 0;
  const rec = recorder();
  const stream = newStream(rec.sink, 0);
  stream.start();

  const first = await nextAttach(1);
  hello(first, 0);
  events(first, 1, 3);
  await sleep(50);

  // Q3.715: a socket dying after a while live is no proof its route did, and proving the route again first is a round trip
  // the reader waits through. The while is on the monotonic clock, which is moved here rather than waited out.
  const before = forgotten;
  const suspectedBefore = suspected;
  const whileLive = stream.status().downSince;
  const diedAt = Date.now();
  const second = await aged(async () => {
    first.terminate();
    return nextAttach(2);
  });
  const lostAt = stream.status().downSince;
  report("a socket that dies after a while live is redialled at once", Date.now() - diedAt < 400, `${String(Date.now() - diedAt)}ms`);
  check(
    "on the route it rode, which is kept, while what else rode it is suspected",
    [forgotten - before, suspected - suspectedBefore],
    [0, 1],
  );
  check("and reconnects from the cursor, not from zero", second.since, 3);
  second.terminate();
  const third = await nextAttach(3);
  report("a redial that dies before its hello is the route's own failure, and drops the memo", forgotten > before, `forgetRoute called ${forgotten - before}×`);
  check("and it still asks from the cursor", third.since, 3);
  // What a reader is shown waits on how long the stream has been down, so a retry that fails may not start that count again.
  const stillLostAt = stream.status().downSince;
  hello(third, 3);
  events(third, 4, 6);
  await sleep(50);
  check(
    "the loss is dated once: null while live, the same moment through every retry, and null again at the hello",
    [whileLive, lostAt !== null, stillLostAt === lostAt, stream.status().downSince],
    [null, true, true, null],
  );
  check("no event is repeated and none is skipped", rec.seqs, [1, 2, 3, 4, 5, 6]);

  // A socket that says hello and dies would otherwise be dialled without end, some nine times a second, its route never proved again.
  const youngForgotten = forgotten;
  const youngSuspected = suspected;
  const youngAt = Date.now();
  third.terminate();
  const fourth = await nextAttach(4);
  check(
    "one that dies young is the route's to answer for: the memo goes, nothing is merely suspected, and the backoff is waited out",
    [forgotten > youngForgotten, suspected - youngSuspected, Date.now() - youngAt >= 350],
    [true, 0, true],
  );
  const spunFrom = attaches.length;
  const spunAt = Date.now();
  let greeted = fourth;
  while (Date.now() - spunAt < 1_500) {
    hello(greeted, 6);
    await sleep(5);
    const next = attaches.length + 1;
    greeted.close(1011, "internal error");
    greeted = await nextAttach(next);
  }
  report("so a daemon that greets and closes is dialled at the backoff's pace, never in a spin", attaches.length - spunFrom <= 5, `${String(attaches.length - spunFrom)} dials in 1.5s`);
  stream.stop();
}

// Q3.703: a wake keeps a stream that went live after it, or each pass of one wake redials it and the pill comes back.
process.stdout.write("\na stream says when it went live, so a wake keeps a fresh one\n");
{
  attaches.length = 0;
  const rec = recorder();
  const { monotonicNow } = await import("../src/wake.js");
  const stream = newStream(rec.sink, 0);
  const before = monotonicNow();
  stream.start();
  const first = await nextAttach(1);
  check("not live before its hello", stream.liveAfter(before), false);
  hello(first, 0);
  await sleep(40);
  check("live after it, on a socket newer than the moment before the dial", stream.liveAfter(before), true);
  check("and not for a wake that came after it went live", stream.liveAfter(monotonicNow() + 1), false);
  const goneLive = monotonicNow();
  first.terminate();
  await sleep(30);
  check("a dropped socket is not live after anything", stream.liveAfter(before), false);
  const second = await nextAttach(2);
  hello(second, 0);
  await sleep(40);
  check("and the new one counts from its own hello", stream.liveAfter(goneLive), true);
  stream.stop();

  const store = stripComments(readFileSync(new URL("../src/store.ts", import.meta.url), "utf8"));
  check(
    "resume drops only a route not trusted since the absence, and redials only a stream not live since it",
    [
      /if \(!trusted\(connection\.routeSince\(\), since\)\) connection\.abandonRoute\(this\.absentSince\);/.test(store),
      /stream\.ref\.machineId === id && !stream\.liveAfter\(since\)\) stream\.reconnect\(\);/.test(store),
    ],
    [true, true],
  );
  check(
    "every pass counts from the latest absence, raised even while a pass runs, never from a pass's own start",
    [
      /this\.suspectSince = raiseSuspicion\(this\.suspectSince, suspectSince\);\s*return this\.startResume\(reason\);/.test(store),
      /this\.runResume\(reason, this\.suspectSince\)/.test(store),
      /void this\.startResume\("coalesced"\)/.test(store),
      store.includes("lastResumeStartedAt"),
    ],
    [true, true, true, false],
  );
}

// Q3.703, on fake clocks: what one wake keeps, and what a second sleep during its pass does not.
process.stdout.write("\nwhat a wake suspects: the start of the latest absence, not the moment it was noticed\n");
{
  const { raiseSuspicion, trusted, WakeClock, WAKE_AFTER_HIDDEN_MS } = await import("../src/wake.js");
  check("a route proved at the absence's start or after is trusted, one before it or none is not", [trusted(40, 40), trusted(39, 40), trusted(null, 0)], [true, false, false]);
  check("suspicion only rises, and a report of none leaves it", [raiseSuspicion(40, 10), raiseSuspicion(40, 90), raiseSuspicion(40, null)], [40, 90, 40]);

  // Wall clock in seconds-scale ms, monotonic in its own units: the answer must be the monotonic one.
  const clock = new WakeClock(1_000, 10, true);
  check("a tick on time reports no absence", clock.tick(2_000, 11), null);
  const slept = clock.tick(600_000, 12);
  check("a tick past the threshold reports when the sleep began: the previous tick, on the monotonic clock", slept, 11);
  check("a wall clock set back reports one too", new WakeClock(5_000, 50, true).tick(4_000, 51), 50);

  // The bug: a route the first wake rebuilt, then a second sleep while that wake's pass still ran.
  let since = raiseSuspicion(0, slept);
  const rebuilt = 20;
  check("the first wake keeps what its own pass rebuilt", trusted(rebuilt, since), true);
  clock.tick(601_000, 21);
  check("one wake's duplicate events, with no new sleep, move nothing", [clock.tick(602_000, 22), raiseSuspicion(since, null)], [null, since]);
  const again = clock.tick(900_000, 30);
  since = raiseSuspicion(since, again);
  check("a second sleep during the pass reports its own start, and the queued pass no longer trusts the rebuilt route", [again, trusted(rebuilt, since)], [22, false]);

  const view = new WakeClock(0, 0, true);
  view.hide(1_000, 100);
  check("a tab switch is no wake", view.show(1_000 + WAKE_AFTER_HIDDEN_MS - 1, 200).wake, false);
  view.hide(50_000, 300);
  check("a long absence is one, counted from the hide", view.show(50_000 + WAKE_AFTER_HIDDEN_MS, 400), { wake: true, since: 300 });

  // Q3.764: what is drawn is weighed on a clock that stops while nobody is looking.
  const { drawnNow, isAway, monotonicNow, noteBack, noteHidden, seenSince } = await import("../src/wake.js");
  const left = monotonicNow();
  noteHidden(left);
  noteHidden(left + 500);
  check("the clock what is drawn is weighed on stands still from the first hide", [isAway(), drawnNow()], [true, left]);
  noteBack(left + 1);
  check(
    "a wait begun before the return is as old as the return, and one begun after it is as old as it is",
    [isAway(), seenSince(left - 60_000), seenSince(left), seenSince(left + 5)],
    [false, left + 1, left + 1, left + 5],
  );

  const net = new WakeClock(0, 0, true);
  check("online with no offline seen suspects nothing: it is the duplicate a wake fires", net.online(), null);
  net.offline(500);
  net.offline(600);
  check("online after offline suspects from the first offline, once", [net.online(), net.online()], [500, null]);
}

process.stdout.write("\nwhich answered request means the machine is gone\n");
{
  const { ApiError, meansMachineGone, meansRestartRefused } = await import("../src/http.js");
  const err = (status: number, code: string): unknown => new ApiError(status, code, `${code}`);

  check("the relay saying there is no tunnel does", meansMachineGone(err(503, "no_tunnel")), true);
  check("and the relay refusing one over the machine limit", meansMachineGone(err(403, "machine_over_limit")), true);
  check("and one whose owner is banned", meansMachineGone(err(403, "owner_disabled")), true);

  // `turn_in_flight` is the one config refusal the strip swallows; keyed on the code, since other 409s stay loud. Q3.429.
  check("the restart refusal is the one the row already answered", meansRestartRefused(err(409, "turn_in_flight")), true);
  check(
    "and every other config refusal still reaches the screen",
    [
      meansRestartRefused(err(409, "session_busy")),
      meansRestartRefused(err(409, "session_not_ready")),
      meansRestartRefused(err(409, "session_terminal")),
      meansRestartRefused(err(502, "agent_config_failed")),
      meansRestartRefused(err(400, "invalid_config_value")),
      meansRestartRefused(new TypeError("fetch failed")),
    ],
    [false, false, false, false, false, false],
  );
  {
    const bar = readFileSync(new URL("../src/ui/AgentConfigBar.tsx", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    check("the strip still raises a toast, twice", (bar.match(/toast\(/g) ?? []).length, 2);
    check("and suppresses exactly one code", (bar.match(/meansRestartRefused\(/g) ?? []).length, 1);
    const registrySrc = readFileSync(new URL("../../../src/registry.ts", import.meta.url), "utf8");
    check("the mirrored ultracode value is the daemon's", /ULTRACODE_CHOICE = "ultracode"/.test(registrySrc), true);
    check("and the name the chip reserves width for", /name: "Ultracode"/.test(registrySrc), true);
  }
  check("but the caller being banned is not a fact about a route", meansMachineGone(err(403, "user_disabled")), false);
  check("the daemon saying a path is unresponsive does not", meansMachineGone(err(503, "unresponsive")), false);
  check("nor does an expired token", meansMachineGone(err(401, "token_expired")), false);
  check("nor does an unknown session", meansMachineGone(err(404, "session_not_found")), false);
  check("nor does a transport failure", meansMachineGone(new TypeError("fetch failed")), false);
}

process.stdout.write("\na machine that moved to another relay\n");
{
  const cp = await import("../src/cp.js");
  const { MachineConnection } = await import("../src/machine.js");
  const { ApiError } = await import("../src/http.js");

  const realFetch = globalThis.fetch;
  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  // `probeRoute` refuses the relay arm without an announced key, so every mint fixture carries one.
  const MACHINE_KEY = "A".repeat(43);
  let routedTo = "https://r1.example";
  let holdsTunnel = "https://r1.example";
  let transportDown = false;
  const mints: string[] = [];
  const daemonCalls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    if (url === "/v1/tokens") {
      mints.push(routedTo);
      const now = Date.now();
      return json({
        token: `jws-${mints.length}`,
        expiresAt: now + 300_000,
        serverTime: now,
        machine: { relayUrl: routedTo, relayOnline: true, key: MACHINE_KEY },
      });
    }
    daemonCalls.push(url);
    if (transportDown) throw new TypeError("fetch failed");
    if (!url.startsWith(holdsTunnel)) {
      return json({ error: { code: "no_tunnel", message: "no tunnel for this machine" } }, 503);
    }
    return json(url.endsWith("/health") ? { ok: true } : { sessions: [] });
  }) as typeof fetch;

  cp.setSession("rs_relaymove");
  const connection = new MachineConnection(
    {
      id: "m_move",
      name: "laptop",
      relayUrl: "https://r1.example",
      relayOnline: true,
      enrolled: true,
      owned: true,
      scopes: [],
    } as never,
    () => {},
    fetchChannel,
  );

  const settled = await connection.resolveRoute();
  check("it settles on the relay the control plane named", settled?.base, "https://r1.example");
  check("having minted exactly once to learn that", mints.length, 1);

  routedTo = "https://r2.example";
  holdsTunnel = "https://r2.example";

  const refused = await connection.request("/sessions").then(
    () => "resolved",
    (error: unknown) => (ApiError.isApiError(error) ? error.code : String(error)),
  );
  check("the next request is refused by the relay it still believes in", refused, "no_tunnel");

  // `refetchRoute` runs in the background so the failing request still throws its own error.
  await sleep(30);
  report(
    "which re-asks the control plane where the machine is",
    mints.length === 2,
    `mints: ${JSON.stringify(mints)}`,
  );
  check("so the held route moves with it", connection.state().relayUrl, "https://r2.example");

  const moved = await connection.resolveRoute();
  check("and the next resolve lands on the relay that holds the tunnel", moved?.base, "https://r2.example");
  report(
    "with no probe ever aimed at the wrong relay twice",
    daemonCalls.filter((url) => url.startsWith("https://r1.example")).length === 2,
    `r1: ${JSON.stringify(daemonCalls.filter((url) => url.startsWith("https://r1.example")))}`,
  );

  // A transport failure re-probes without re-minting, or flaky LTE would mint a token per dropped request.
  const before = mints.length;
  transportDown = true;
  await connection.request("/sessions").then(
    () => undefined,
    () => undefined,
  );
  check("but a dropped request re-probes without re-asking", mints.length, before);
  check("and still gives up the route memo", connection.state().route, null);

  globalThis.fetch = realFetch;
  cp.clearSession();
}

process.stdout.write("\na relayed download, a piece at a time\n");
{
  const cp = await import("../src/cp.js");
  const { MachineConnection, DOWNLOAD_PIECE_BYTES, contentRange } = await import("../src/machine.js");
  const { ApiError } = await import("../src/http.js");

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL): Promise<Response> => {
    if (String(input) !== "/v1/tokens") throw new TypeError("nothing but the mint goes over fetch here");
    const now = Date.now();
    return new Response(
      JSON.stringify({
        token: "jws-pieces",
        expiresAt: now + 300_000,
        serverTime: now,
        machine: { relayUrl: "https://r1.example", relayOnline: true, key: "A".repeat(43) },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  cp.setSession("rs_pieces");

  // Two whole pieces and a short third, so both the boundary and the tail are crossed.
  const file = new Uint8Array(2 * DOWNLOAD_PIECE_BYTES + 12_345).map((_, at) => at % 251);
  let honoursRanges = true;
  let tagAfterFirst = '"v1"';
  const asked: { path: string; range: string | undefined; alone: boolean | undefined }[] = [];
  const channel = (() => ({
    async request(wanted: { path: string; headers?: Record<string, string>; alone?: boolean }) {
      if (wanted.path === "/health") {
        return { status: 200, statusText: "OK", headers: { "content-type": "application/json" }, body: new TextEncoder().encode('{"ok":true}') };
      }
      asked.push({ path: wanted.path, range: wanted.headers?.["range"], alone: wanted.alone });
      const match = /^bytes=(\d+)-(\d+)$/.exec(wanted.headers?.["range"] ?? "");
      if (!honoursRanges || match === null) {
        return { status: 200, statusText: "OK", headers: { "content-type": "application/octet-stream" }, body: file };
      }
      const start = Number(match[1]);
      const end = Math.min(Number(match[2]), file.length - 1);
      return {
        status: 206,
        statusText: "Partial Content",
        headers: {
          "content-type": "application/octet-stream",
          "content-range": `bytes ${String(start)}-${String(end)}/${String(file.length)}`,
          etag: start === 0 ? '"v1"' : tagAfterFirst,
        },
        body: file.slice(start, end + 1),
      };
    },
    openSocket(): unknown {
      throw new Error("no socket in this section");
    },
    dropRedialable(): void {},
    dropIdle(): void {},
    closeDialledBefore(): void {},
    dispose(): void {},
  })) as never;
  const connection = new MachineConnection(
    { id: "m_pieces", name: "laptop", relayUrl: "https://r1.example", relayOnline: true, enrolled: true, owned: true, scopes: [] } as never,
    () => {},
    channel,
  );
  const bytesOf = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

  const whole = await bytesOf(await connection.download("/sessions/s_one/uploads/f_big"));
  check("a file three pieces long arrives whole", whole.length, file.length);
  check("byte for byte, in order", whole.every((byte, at) => byte === file[at]), true);
  check(
    "asked for as consecutive ranges, none longer than a piece",
    asked.map((entry) => entry.range),
    [0, 1, 2].map((n) => `bytes=${String(n * DOWNLOAD_PIECE_BYTES)}-${String((n + 1) * DOWNLOAD_PIECE_BYTES - 1)}`),
  );
  // A pooled connection carries whatever window its earlier answers left it (Q6.120).
  check("and each piece on a connection of its own", asked.map((entry) => entry.alone), [true, true, true]);

  asked.length = 0;
  honoursRanges = false;
  const older = await bytesOf(await connection.download("/sessions/s_one/uploads/f_big"));
  check("a daemon that ignores the range answers 200, and that is the whole file", [older.length, asked.length], [file.length, 1]);

  honoursRanges = true;
  tagAfterFirst = '"v2"';
  const changed = await connection.download("/sessions/s_one/files?path=notes.md").then(
    () => "spliced",
    (error: unknown) => (ApiError.isApiError(error) ? error.code : String(error)),
  );
  check("a file rewritten between two pieces is refused rather than spliced", changed, "file_changed");

  check("a range header is read as serveFile writes it", contentRange("bytes 0-9/10"), { start: 0, end: 9, total: 10 });
  check("and one that runs past its own total is nothing", contentRange("bytes 0-10/10"), null);
  check("as is the unsatisfiable form", contentRange("bytes */10"), null);
  check("and a missing one", contentRange(undefined), null);
  check("a piece leaves room in a 1 MiB stream window for the frames around it", DOWNLOAD_PIECE_BYTES <= 768 * 1024, true);

  globalThis.fetch = realFetch;
  cp.clearSession();
}

process.stdout.write("\nwhich failed call may have changed something\n");
{
  const cp = await import("../src/cp.js");
  const { MachineConnection } = await import("../src/machine.js");
  const { errorText } = await import("../src/http.js");
  const DOUBT = "the connection failed, and whether the request arrived is not known";
  const realFetch = globalThis.fetch;
  let mints = true;
  globalThis.fetch = (async () => {
    if (!mints) throw new TypeError("Failed to fetch");
    return new Response(
      JSON.stringify({ token: "a.b.c", expiresAt: Date.now() + 1_000, machine: { relayUrl: "https://r1.example", relayOnline: true, key: "A".repeat(43) } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  cp.setSession("rs_lost");
  const channel = (() => ({
    async request(wanted: { path: string }) {
      if (wanted.path !== "/health" && wanted.path !== "/agents") throw new Error("the channel closed");
      return { status: 200, statusText: "OK", headers: {}, body: new TextEncoder().encode('{"ok":true}') };
    },
    openSocket(): unknown {
      throw new Error("no socket in this section");
    },
    dropRedialable(): void {},
    dropIdle(): void {},
    closeDialledBefore(): void {},
    dispose(): void {},
  })) as never;
  const connect = (): InstanceType<typeof MachineConnection> =>
    new MachineConnection(
      { id: "m_lost", name: "laptop", relayUrl: "https://r1.example", relayOnline: true, enrolled: true, owned: true, scopes: [] } as never,
      () => {},
      channel,
    );
  const said = async (init: RequestInit): Promise<string> => await connect().request("/sessions/s_one", init).then(() => "answered", errorText);
  check("a lost read says the connection failed, and no more", await said({}), "the connection failed");
  check("a lost write says it may have arrived", [await said({ method: "POST", body: "{}" }), await said({ method: "DELETE" })], [DOUBT, DOUBT]);

  // The route is held and the token has died, so the write never leaves.
  const held = connect();
  await held.request("/agents");
  await new Promise((resolve) => setTimeout(resolve, 1_050));
  mints = false;
  const unsent = await held.request("/sessions/s_one", { method: "POST", body: "{}" }).then(() => "answered", errorText);
  check("a write whose token could not be had never left, and is not said to be in doubt", unsent, "the connection failed");
  globalThis.fetch = realFetch;
  cp.clearSession();
}

process.stdout.write("\nwhat a failed call puts on screen\n");
{
  const { ApiError, errorText } = await import("../src/http.js");

  check(
    "an answered failure reads as the service wrote it",
    errorText(new ApiError(409, "machine_exists", "you already have a machine called that")),
    "you already have a machine called that",
  );
  check("and the code is not smuggled into it", errorText(new ApiError(503, "no_tunnel", "no daemon")), "no daemon");

  // `TRANSPORT_TEXT` is not exported, so the literal is copied here and these checks tie it to http.ts.
  const TRANSPORT = "the connection failed, and whether the request arrived is not known";
  check("a dead network says what is known and what is not", errorText(new TypeError("Failed to fetch")), TRANSPORT);
  check("an abort says the same thing, because it means the same thing", errorText(new DOMException("The operation was aborted.", "TimeoutError")), TRANSPORT);
  check("and so does a request this client gave up on", errorText(new TypeError("upload stalled")), TRANSPORT);
  check("in the register of the answers it sits beside", [/^[a-z]/.test(TRANSPORT), /[.!?]$/.test(TRANSPORT)], [true, false]);
  check("and it does not advise a retry it cannot promise", /try again|retry|reload|refresh/i.test(TRANSPORT), false);
  // Q3.778: what cannot have changed anything is not said to be in doubt.
  const { changedNothing, isRead } = await import("../src/http.js");
  const lostRead = new TypeError("Failed to fetch");
  check("a read that was lost is only a failed connection", errorText(changedNothing(lostRead)), "the connection failed");
  check("and is still the error its callers match on", changedNothing(lostRead), lostRead);
  check("a refusal keeps its own words", errorText(changedNothing(new ApiError(404, "gone", "no such question"))), "no such question");
  check("a read is GET, said or left out", [isRead(undefined), isRead("get"), isRead("DELETE"), isRead("POST")], [true, true, false, false]);
  check("a thrown string renders", errorText("boom"), "boom");
  check("so does a thrown object", errorText({ nope: true }), "[object Object]");
  check("and nothing at all still says something", [errorText(null), errorText(undefined)], ["null", "undefined"]);
}

process.stdout.write("\nreading a body without a Response\n");
{
  const { ApiError, parseBody } = await import("../src/http.js");
  const caught = (fn: () => unknown): InstanceType<typeof ApiError> | null => {
    try {
      fn();
      return null;
    } catch (error) {
      return ApiError.isApiError(error) ? error : null;
    }
  };

  check("a 2xx parses to its body", parseBody(200, "OK", '{"a":1}'), { a: 1 });
  check("an empty 2xx is null rather than a throw", parseBody(202, "Accepted", ""), null);

  const repeat = caught(() => parseBody(409, "", '{"recorded":true,"repeat":true,"outcome":"selected"}'));
  check("a 409 with a success-shaped body still throws", repeat !== null, true);
  check("and keeps the whole body, so the caller can see it landed", repeat?.body, {
    recorded: true,
    repeat: true,
    outcome: "selected",
  });
  check("with no envelope, the code falls back to the status", repeat?.code, "http_409");

  const envelope = caught(() =>
    parseBody(404, "", '{"error":{"code":"session_not_found","message":"no such session","detail":{"id":"x"}}}'),
  );
  check("an envelope maps to code", envelope?.code, "session_not_found");
  check("to message", envelope?.message, "no such session");
  check("and to detail", envelope?.detail, { id: "x" });

  check("a 2xx of HTML parses to null rather than throwing", parseBody(200, "OK", "<html>x</html>"), null);
  const html = caught(() => parseBody(502, "Bad Gateway", "<html>captive portal</html>"));
  check("HTML on a 502 becomes the message", html?.message, "<html>captive portal</html>");
  check("and the status becomes the code", html?.code, "http_502");
  const bare = caught(() => parseBody(500, "Internal Server Error", ""));
  check("an empty error body falls back to the status text", bare?.message, "Internal Server Error");
}

process.stdout.write("\nwhat content type a body gets\n");
{
  const { contentTypeFor } = await import("../src/http.js");

  check("a string is json", contentTypeFor(JSON.stringify({ text: "hi" })), "application/json");
  check("a blob is bytes", contentTypeFor(new Blob([new Uint8Array([1, 2])])), "application/octet-stream");
  // The relay used to send a pasted screenshot as bare bytes, so the agent was handed a file where it takes an image.
  check("unless it carries a type of its own", contentTypeFor(new Blob([new Uint8Array([1])], { type: "image/png" })), "image/png");
  check("so is an array buffer", contentTypeFor(new ArrayBuffer(4)), "application/octet-stream");
  check("and a typed array", contentTypeFor(new Uint8Array([1])), "application/octet-stream");
  check("no body means no header", contentTypeFor(undefined), null);
  check("and neither does an explicit null", contentTypeFor(null), null);
}

process.stdout.write("\nhow long an upload is given\n");
{
  const { uploadDeadlines } = await import("../src/machine.js");
  const { MAX_UPLOAD_BYTES } = await import("../src/wire.js");
  const MiB = 1024 * 1024;

  check("a tiny upload gets at least what any request gets", uploadDeadlines(1).hardMs >= 15_000, true);
  check(
    "the largest file this daemon takes is still governed by the formula",
    uploadDeadlines(MAX_UPLOAD_BYTES).hardMs < uploadDeadlines(1024 * MiB).hardMs,
    true,
  );
  check("and the ceiling is what bounds anything past it", uploadDeadlines(1024 * MiB).hardMs, 45 * 60_000);
  check(
    "so 100 MiB gets a budget matched to the floor it assumes",
    uploadDeadlines(MAX_UPLOAD_BYTES).hardMs,
    20_000 + Math.ceil((100 * MiB) / 50),
  );

  let monotone = true;
  let previous = 0;
  for (const bytes of [0, 1, 64 * 1024, MiB, 5 * MiB, 25 * MiB, 100 * MiB]) {
    const { hardMs } = uploadDeadlines(bytes);
    if (hardMs < previous) monotone = false;
    previous = hardMs;
  }
  check("and the cap never shrinks as the file grows", monotone, true);

  check("the stall budget is independent of size", uploadDeadlines(MiB).stallMs, uploadDeadlines(100 * MiB).stallMs);
  check("a nonsense size still gets the floor", uploadDeadlines(-1).hardMs >= 15_000, true);
}

// A client that gives up first turns a slow, healthy answer into a transport failure, and a healthy machine is drawn unreachable.
process.stdout.write("\nhow long a slow route is given\n");
{
  const { SLOW_ROUTE_FLOOR_MS, SLOW_ROUTE_MARGIN_MS, slowRoute, slowRouteTimeout } = await import("../src/machine.js");

  // Read off src/, never restated here, so raising a daemon budget fails this section rather than a request.
  const sources = new Map<string, string>();
  const daemonMs = (file: string, name: string): number => {
    const src = sources.get(file) ?? readFileSync(new URL(`../../../src/${file}`, import.meta.url), "utf8");
    sources.set(file, src);
    const expr = new RegExp(`^(?:export )?const ${name} = ([^;]+);`, "m").exec(src)?.[1];
    if (expr === undefined) return Number.NaN;
    return expr
      .split("*")
      .map((factor) => factor.trim())
      .reduce((product, factor) => product * (/^[\d_]+$/.test(factor) ? Number(factor.replaceAll("_", "")) : daemonMs(file, factor)), 1);
  };

  type Budget = readonly [file: string, name: string];
  // A CLI's --version, then its status command.
  const availability: Budget[] = [
    ["runtime/local.ts", "LOGIN_PROBE_TIMEOUT_MS"],
    ["runtime/local.ts", "LOGIN_PROBE_TIMEOUT_MS"],
  ];
  // Session.start on an ask: nothing races it end to end the way START_TIMEOUT_MS does a session's.
  const askedStart: Budget[] = [
    ["acp/client.ts", "HANDSHAKE_TIMEOUT_MS"],
    ["acp/client.ts", "AUTHENTICATE_TIMEOUT_MS"],
    ["session.ts", "LAUNCH_SESSION_TIMEOUT_MS"],
  ];
  // A queued ask may wait out SLOT_WAIT_MS before its spawn; ASK_TIMEOUT_MS bounds a prompt, which a capability read sends none of.
  const capabilities: Budget[] = [
    ...availability,
    ["agentask.ts", "SLOT_WAIT_MS"],
    ...askedStart,
    ["acp/client.ts", "LIST_PROVIDERS_TIMEOUT_MS"],
  ];
  const pluginRestart: Budget[] = [
    ["plugins/runtime.ts", "PLUGIN_STOP_DEADLINE_MS"],
    ["plugins/runtime.ts", "PLUGIN_START_TIMEOUT_MS"],
    ["plugins/runtime.ts", "PLUGIN_STOP_DEADLINE_MS"],
  ];
  const agentStart: Budget = ["registry.ts", "START_TIMEOUT_MS"];
  const chains: [verb: string, path: string, budgets: Budget[]][] = [
    ["POST", "/sessions", [...availability, ["git.ts", "GIT_TIMEOUT_MUTATE_MS"], agentStart]],
    // A task that starts launches its agent as a session does; the brief is then accepted without waiting on it.
    ["POST", "/tasks", [...availability, ["git.ts", "GIT_TIMEOUT_MUTATE_MS"], agentStart]],
    ["POST", "/tasks/t_1/start", [...availability, ["git.ts", "GIT_TIMEOUT_MUTATE_MS"], agentStart]],
    // The config agent's folder is its own, so no worktree is made.
    ["POST", "/board/agent", [...availability, agentStart]],
    ["POST", "/sessions/s_1/resume", [agentStart]],
    // A control that restarts or wakes the agent, then restores the rest of its config.
    ["POST", "/sessions/s_1/config", [agentStart, ["session.ts", "SET_CONFIG_TIMEOUT_MS"]]],
    // Waits out a restart already running, wakes an interrupted session, then may open a fresh conversation for a /clear.
    ["POST", "/sessions/s_1/prompt", [agentStart, ["session.ts", "SET_CONFIG_TIMEOUT_MS"], agentStart, ["session.ts", "NEW_SESSION_TIMEOUT_MS"]]],
    ["GET", "/agents", availability],
    ["GET", "/agents/capabilities", capabilities],
    ["GET", "/agent-auth", availability],
    // CAPABILITY_READ_BUDGET_MS is tested only before the read starts, and a write joins a sweep's queued read.
    ["POST", "/custom-agents", capabilities],
    ["PATCH", "/custom-agents/ca_1234abcd", capabilities],
    ["POST", "/plugins/source", [["plugins/source.ts", "PLUGIN_SOURCE_TIMEOUT_MS"], ...pluginRestart]],
    ["POST", "/plugins/p_1/state", pluginRestart],
  ];
  const total = (budgets: Budget[]): number => budgets.reduce((sum, [file, name]) => sum + daemonMs(file, name), 0);

  check(
    "every budget a chain names is still in src/",
    [
      ...new Set(
        chains
          .flatMap(([, , budgets]) => budgets)
          .filter(([file, name]) => !(daemonMs(file, name) > 0))
          .map(([file, name]) => `${file} ${name}`),
      ),
    ],
    [],
  );
  check("and every chain is about a slow route", chains.filter(([verb, path]) => !slowRoute(verb, path)).map(([verb, path]) => `${verb} ${path}`), []);

  // Each branch of the client's table is evaluated alone, so a slow route added without a chain here fails.
  const machine = stripComments(readFileSync(new URL("../src/machine.ts", import.meta.url), "utf8"));
  const at = machine.indexOf("function daemonChainMs(");
  const table = at < 0 ? "" : machine.slice(at, machine.indexOf("\n}\n", at));
  const branches = [...table.matchAll(/if \(([\s\S]*?)\) return [\d_]+;/g)].map((one) => one[1] ?? "");
  const matches = branches.map((branch) => new Function("verb", "path", `return ${branch};`) as (verb: string, path: string) => boolean);
  report("the client's branches were found", branches.length > 1, `${String(branches.length)} branches`);
  check(
    "and every one of them has a chain",
    branches.filter((_, index) => !chains.some(([verb, path]) => matches[index]?.(verb, path) === true)),
    [],
  );

  const outwaits = chains.map(([verb, path, budgets]) => {
    const timeout = slowRouteTimeout(verb, path) ?? 0;
    return { route: `${verb} ${path}`, timeout, chain: total(budgets) };
  });
  const short = outwaits.filter((one) => !(one.timeout >= one.chain + SLOW_ROUTE_MARGIN_MS));
  report(
    "⭐ each slow route outwaits its own daemon chain by the margin",
    short.length === 0,
    (short.length === 0 ? outwaits : short).map((one) => `${one.route} ${String(one.timeout)} over ${String(one.chain)}`).join("; "),
  );
  check("and none gets less than the floor", outwaits.filter((one) => one.timeout < SLOW_ROUTE_FLOOR_MS).map((one) => one.route), []);
  check("while a route with no chain keeps the ordinary deadline", slowRouteTimeout("GET", "/sessions"), null);

  // Not a check: the daemon's relay end cuts an idle request and answers 502, below these chains, and that is src/e2ee.ts's to change.
  const idleCut = daemonMs("e2ee.ts", "UPSTREAM_IDLE_TIMEOUT_MS");
  const cut = outwaits.filter((one) => one.chain > idleCut).map((one) => `${one.route} (${String(one.chain)})`);
  if (cut.length > 0) {
    process.stdout.write(`  note  over the relay the daemon answers 502 after ${String(idleCut)}ms idle, before: ${cut.join(", ")}\n`);
  }
}

process.stdout.write("\nthe close-code table\n");
{
  // What each close asks of the route. Only a transport close asks anything: the memo, of a socket that died young, and
  // no more than a suspicion of one that had been live a while (Q3.715). This client's own redial close asks nothing.
  for (const [code, label, old, forgets, suspects] of [
    [4401, "an expiry close", false, false, false],
    [4003, "a slow-consumer close", false, false, false],
    [1011, "an internal-error close on a socket just greeted", false, true, false],
    [1011, "an internal-error close on a socket live a while", true, false, true],
    [CLOSE_REDIAL, "this client's own close of a stream it means to dial again", false, false, false],
    [CLOSE_REDIAL, "the same on a socket live a while", true, false, false],
  ] as const) {
    attaches.length = 0;
    const rec = recorder();
    const stream = newStream(rec.sink, 0);
    stream.start();
    const attach = await nextAttach(1);
    hello(attach, 0);
    await sleep(30);

    const before = forgotten;
    const suspectedBefore = suspected;
    const closeIt = async (): Promise<void> => {
      attach.close(code, "bye");
      await sleep(80);
    };
    await (old ? aged(closeIt) : closeIt());
    check(
      `${label} ${forgets ? "drops" : "keeps"} the route memo and suspects ${suspects ? "what rode the route with it" : "nothing"}`,
      [forgotten > before, suspected > suspectedBefore],
      [forgets, suspects],
    );
    if (code === CLOSE_REDIAL) {
      const again = await attachWithin(2, 400);
      report("and is dialled again at once", again !== null, `${String(attaches.length)} socket(s) opened`);
    }
    stream.stop();
  }

  attaches.length = 0;
  const rec = recorder();
  const stream = newStream(rec.sink, 0);
  stream.start();
  const attach = await nextAttach(1);
  hello(attach, 0);
  await sleep(30);
  attach.close(4404, "no such session");
  await sleep(80);
  check("a 4404 reports the session as gone", rec.vanished, 1);
  stream.stop();
}
