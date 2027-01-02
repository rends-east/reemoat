// Left scripts/authcheck.ts with the relay: the headers and ping a tunnel dial carried. Verbatim from 0c55b25, not run; `statement`, `endorsement`, `root`, `k1`, `k2` are authcheck's.
import {
  KEYSET_HEADER,
  KEYSET_ROOT_HEADER,
  KEYSET_VERSION_HEADER,
  formatKeysetPing,
  parseKeysetPing,
  parseKeysetVersion,
  readKeysetHeaders,
} from "../daemon/src/relay/protocol.js";

  check("the dial announces a version as digits", [parseKeysetVersion("12"), parseKeysetVersion(["7", "9"]), parseKeysetVersion("0")], [12, 7, 0]);
  check("and anything else is no announcement", [parseKeysetVersion("1.5"), parseKeysetVersion("-1"), parseKeysetVersion("v2"), parseKeysetVersion(undefined)], [null, null, null, null]);
  check("the ping carries the newest version", parseKeysetPing(formatKeysetPing(42)), 42);
  // Literals from here: a daemon and a relay from different releases meet on these bytes, and a round trip would agree with any spelling.
  check("spelled as every release spells it", [formatKeysetPing(42), parseKeysetPing("ks:42")], ["ks:42", 42]);
  check(
    "and the dial's three headers the names another release reads",
    [KEYSET_HEADER, KEYSET_ROOT_HEADER, KEYSET_VERSION_HEADER],
    ["x-reemoat-keyset", "x-reemoat-root", "x-reemoat-keyset-version"],
  );
  check("and a ping that carries something else says nothing", [parseKeysetPing(""), parseKeysetPing("ks:"), parseKeysetPing("42")], [null, null, null]);
  const headers = readKeysetHeaders(statement(1, [k1]), `${endorsement(root, k1)} not-a-jws ${endorsement(root, k2)}`);
  check("the 101's headers are read as a statement and its endorsements", [headers.statement !== null, headers.endorsements.length], [true, 2]);
  check("and absent headers as neither", readKeysetHeaders(undefined, undefined), { statement: null, endorsements: [] });

// And what it said of enrollment's lock and device approval, with daemon.ts as it stood (legacy/relay/daemon/as-at-0c55b25/scripts).
  // Only ever turns the lock on, so nothing but the word itself counts (Q1.665).
  check(
    "a machine locks itself from the start only when told to in so many words",
    [older, parseEnrollResponse({ ...base, deviceLock: false }), parseEnrollResponse({ ...base, deviceLock: "true" }), parseEnrollResponse({ ...base, deviceLock: true })].map(
      (answer) => answer.deviceLock,
    ),
    [false, false, false, true],
  );
  check(
    "and skips asking about new devices only when told so, as for a machine its owner has no terminal on",
    [older, parseEnrollResponse({ ...base, deviceApproval: null }), parseEnrollResponse({ ...base, deviceApproval: false })].map((answer) => answer.deviceApproval),
    [true, true, false],
  );
  const daemonEntry = readFileSync(new URL("./daemon.ts", import.meta.url), "utf8");
  check(
    "before it dials, on a listener the lock covers, and never taking a lock off",
    [
      /result\.deviceLock && listensOn === "loopback"\) \{\s*deviceGate\.setLocked\(true\)/.test(daemonEntry),
      daemonEntry.indexOf("await buildVerifier()") < daemonEntry.indexOf("RelayTunnel.start({"),
      (daemonEntry.match(/deviceGate\.setLocked/g) ?? []).length,
    ],
    [true, true, 1],
  );
