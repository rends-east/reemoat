// Moved out of scripts/daemoncheck.store-and-worktrees.ts: the machine-key rotation a tunnel 409 spent. Not run.
  const announcing = again.machineKeys.active();
  if (announcing === null) throw new Error("the race fixture lost its live key");
  const rotate = machineKeyRotation(again.machineKeys, announcing);
  const promoted = rotate();
  check("a 409 on the kept key promotes the other one this machine holds", promoted?.kth, kthOf(newer));
  check("and hands back the public half the next dial announces", promoted?.machineKey, b64(newer.publicKey));
  check("the store answers the promoted key from here on", again.machineKeys.active()?.kth, kthOf(newer));
  check("with exactly one row live throughout", liveCount(again.db), 1);
  // Finite: the booted key is in tried from the start and every candidate is added before promotion, so this can never loop.
  check("and nothing is ever offered twice", rotate(), null);

  const lonePath = join(sandbox, "machinekey-lone", "reemoat.db");
  mkdirSync(dirname(lonePath), { recursive: true });
  const lone = openStores({ path: lonePath, instanceId: "i_lone" });
  const loneKey = ensureMachineKey(lone.machineKeys, now);
  check("a machine holding one key has nothing to promote"(lone.machineKeys, loneKey)(), null);
  check("and nothing was retired finding that out", lone.machineKeys.active()?.kth, loneKey.kth);
  check("nor anything created", lone.machineKeys.all().length, 1);
  lone.close();
// Read off the files, comment-stripped, since no in-process driver reaches scripts/daemon.ts or the tunnel's 409 arm.
// machineKey and staticKey are one key's halves, so nothing may read the pair the tunnel was started with.
process.stdout.write("\nwhere the promoted key is actually announced\n");
{
  // Block and whole-line comments only: stripping to end of line would eat the https:// inside a string.
  const withoutComments = (source: string): string =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const daemonEntry = withoutComments(readFileSync(new URL("../scripts/daemon.ts", import.meta.url), "utf8"));
  const tunnelSrc = withoutComments(readFileSync(new URL("../src/relay/tunnel.ts", import.meta.url), "utf8"));

  check(
    "the daemon hands the tunnel a rotation over its own machine-key store",
    /rotateMachineKey:\s*machineKeyRotation\(stores\.machineKeys,\s*machineKey\)/.test(daemonEntry),
    true,
  );
  check(
    "and the 409 arm is what spends it, inside the guard that keeps it from escaping",
    /status === 409\s*\)\s*\{[\s\S]{0,240}?try\s*\{\s*promoted = this\.options\.rotateMachineKey\?\.\(\) \?\? null;\s*\}\s*catch/.test(
      tunnelSrc,
    ),
    true,
  );
  check(
    "moving both halves of the key together",
    /this\.machineKey = promoted\.machineKey;\s*this\.staticKey = promoted\.staticKey;/.test(tunnelSrc),
    true,
  );
  report(
    "and nothing in the tunnel reads the pair it was started with again",
    !/this\.options\.machineKey/.test(tunnelSrc) && !/this\.options\.staticKey/.test(tunnelSrc),
    "the dial header and the Noise responder both read the rotated fields",
  );
  // Non-vacuity for all four: a stripper that ate the file would satisfy every absence above.
  report(
    "and both files really were read",
    daemonEntry.includes("RelayTunnel.start({") && tunnelSrc.includes("export class RelayTunnel"),
    `${daemonEntry.length} and ${tunnelSrc.length} chars after stripping`,
  );
}

// Only a real dial shows the second dial carries the promoted key: tunnels with a rotator, with none, and with one that throws.
// random returns 0 once to collapse the first backoff, then 1 so a finished tunnel parks.
process.stdout.write("\nthe second dial, against a relay that answers 409\n");
{
  /** The words an operator reads when there is nothing left to try. Pinned, not paraphrased. */
  const TERMINAL_409 =
    "relay refused the tunnel: this machine announced an encryption key that does not match " +
    "the one the control plane pinned for it, so nothing can reach it and retrying will not help. " +
    "Re-enroll this machine, or have an operator run `cpctl admin clearkey <machineId>`.";

  const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");
  const booted = generateStaticKey();
  const other = generateStaticKey();

  const announced: Array<string | undefined> = [];
  const relay = createServer();
  relay.on("upgrade", (request, socket) => {
    const header = request.headers[MACHINE_KEY_HEADER];
    announced.push(Array.isArray(header) ? header.join(",") : header);
    // A raw status line: an upgrade has no ServerResponse, and a 409 here is what puts the client into unexpected-response.
    socket.write("HTTP/1.1 409 Conflict\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    socket.end();
  });
  await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
  const relayUrl = `http://127.0.0.1:${(relay.address() as AddressInfo).port}`;

  /** Zero once — collapse the first backoff — then the top of the window, so a finished tunnel parks. */
  const collapseFirstBackoff = (): (() => number) => {
    let first = true;
    return () => {
      if (!first) return 1;
      first = false;
      return 0;
    };
  };
  const until = async (done: () => boolean): Promise<boolean> => {
    for (let waited = 0; waited < 5_000; waited += 20) {
      if (done()) return true;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return done();
  };

  /* 1. Two keys on this disk: the refusal is believed and the other one is announced. */
  {
    let offers = 0;
    const said: string[] = [];
    const tunnel = RelayTunnel.start({
      relayUrl,
      tunnelKey: "tk_fixture",
      local: { host: "127.0.0.1", port: 1 },
      machineKey: b64(booted.publicKey),
      staticKey: localStaticKey(booted.secretKey),
      rotateMachineKey: () => {
        offers += 1;
        return offers === 1
          ? { kth: "k_other", machineKey: b64(other.publicKey), staticKey: localStaticKey(other.secretKey) }
          : null;
      },
      random: collapseFirstBackoff(),
      onEvent: (kind, detail) => {
        if (kind === "rejected") said.push(detail);
      },
    });
    const reached = await until(() => announced.length >= 2 && said.length >= 2);
    await tunnel.stop();
    report("a relay answering 409 is dialled twice", reached, `${announced.length} dials, ${said.length} said`);
    check("the first dial announces the key the daemon booted on", announced[0], b64(booted.publicKey));
    check("and the second announces the promoted one", announced[1], b64(other.publicKey));
    report(
      "the operator is told which key is live now",
      said[0] !== undefined && said[0].includes("k_other is live now and the next dial announces it"),
      said[0] ?? "nothing was said",
    );
    check("and an exhausted walk reaches the sentence it always reached", said[1], TERMINAL_409);
  }

  /* 2. One key on this disk, which is every legitimate 409. Nothing may have changed. */
  {
    announced.length = 0;
    const said: string[] = [];
    const tunnel = RelayTunnel.start({
      relayUrl,
      tunnelKey: "tk_fixture",
      local: { host: "127.0.0.1", port: 1 },
      machineKey: b64(booted.publicKey),
      staticKey: localStaticKey(booted.secretKey),
      // Absent rather than a rotator returning null: a daemon predating the rotation passes nothing, and the two must be indistinguishable.
      random: collapseFirstBackoff(),
      onEvent: (kind, detail) => {
        if (kind === "rejected") said.push(detail);
      },
    });
    const reached = await until(() => announced.length >= 2 && said.length >= 2);
    await tunnel.stop();
    report("a tunnel with no rotator still dials twice", reached, `${announced.length} dials, ${said.length} said`);
    check("and says the same thing both times", said.slice(0, 2), [TERMINAL_409, TERMINAL_409]);
    check(
      "announcing the same key, because nothing on this machine moved",
      announced.slice(0, 2),
      [b64(booted.publicKey), b64(booted.publicKey)],
    );
  }

  /* 3. The rotator throws — `SQLITE_BUSY` on a dial path whose own writers are live. */
  {
    announced.length = 0;
    const said: string[] = [];
    const tunnel = RelayTunnel.start({
      relayUrl,
      tunnelKey: "tk_fixture",
      local: { host: "127.0.0.1", port: 1 },
      machineKey: b64(booted.publicKey),
      staticKey: localStaticKey(booted.secretKey),
      rotateMachineKey: () => {
        throw new Error("SQLITE_BUSY: database is locked");
      },
      random: collapseFirstBackoff(),
      onEvent: (kind, detail) => {
        if (kind === "rejected") said.push(detail);
      },
    });
    // Reaching this line is the assertion: without the guard in the tunnel's 409 arm the throw is uncaught and the process dies.
    const reached = await until(() => said.length >= 2);
    await tunnel.stop();
    report("a rotator that throws does not take the daemon with it", reached, said.join(" | ") || "nothing was said");
    report(
      "the cause is said rather than swallowed",
      said[0] !== undefined && said[0].includes("SQLITE_BUSY: database is locked"),
      said[0] ?? "nothing was said",
    );
    check("and it degrades to exactly the pre-rotation sentence", said[1], TERMINAL_409);
    report(
      "and the daemon is still dialling",
      announced.length >= 2,
      `${announced.length} dials after the throw`,
    );
  }

  await new Promise<void>((resolve) => relay.close(() => resolve()));
}

