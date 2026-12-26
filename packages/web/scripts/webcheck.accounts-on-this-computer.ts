import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
import type { NativeBoot } from "../src/native.js";

// The store's half is read off the source, comment-stripped: it cannot be constructed here with a shell behind it.

process.stdout.write("\naccounts on this computer\n");

const slot = await import("../src/slot.js");

function bootWith(fields: Partial<NativeBoot>): NativeBoot {
  return {
    server: "https://app.example",
    credential: null,
    platform: "macos",
    picksFolder: true,
    canHostDaemon: true,
    hostName: "laptop",
    appVersion: "0.0.0",
    durable: true,
    deviceId: null,
    devicePublicKey: null,
    deviceKeyAtRest: null,
    defaultServer: null,
    claimed: null,
    account: null,
    name: null,
    legacy: false,
    deviceBound: false,
    generation: "g_1",
    rebinding: false,
    ...fields,
  };
}

const pending = bootWith({});
const legacy = bootWith({ legacy: true });
const account = bootWith({ account: "https://app.example#u_ada", name: "ada" });
/* An account whose server still has kept items waiting for proof: an account, not a legacy one. */
const accountAwaitingProof = bootWith({ account: "https://app.example#u_ada", name: "ada", legacy: true });

{
  check(
    "a window is pending, legacy or an account, and nothing in a browser",
    [slot.slotOf(null), slot.slotOf(pending), slot.slotOf(legacy), slot.slotOf(account)],
    [null, "pending", "legacy", "account"],
  );
  // The account is read before the legacy flag: the host keeps `legacy` true for an account while kept items still wait for proof.
  check("an attributed account is an account whatever else waits for proof", slot.slotOf(accountAwaitingProof), "account");
}

{
  const exits = (boot: NativeBoot | null, back: string | null | undefined): [boolean, boolean, boolean] => {
    const e = slot.signInExits(boot, back);
    return [e.server, e.back, e.remove];
  };
  const OTHER = "https://other.example#u_bob";
  check(
    "the sign-in screen's exits, for every window and both answers",
    [
      exits(null, OTHER),
      exits(pending, null),
      exits(pending, ""),
      exits(pending, OTHER),
      exits(legacy, null),
      exits(legacy, OTHER),
      exits(account, null),
      exits(account, OTHER),
    ],
    [
      [false, false, false],
      [true, false, false],
      [true, false, false],
      [true, false, false],
      [false, false, true],
      [false, true, true],
      [false, false, true],
      [false, true, true],
    ],
  );
  // `useBackAccount` gives `undefined` until the host replies, and a way back drawn on that would go nowhere.
  check(
    "and a list not answered yet offers no way back",
    [exits(pending, undefined)[0], exits(account, undefined)[1], exits(account, "")[1]],
    [false, false, false],
  );
}

{
  // Run over every value the hook's type admits: a guard for a shape it never returns compiles clean and hides the control for good.
  check(
    "useBackAccount still answers an account, null or undefined",
    /export function useBackAccount\(\): BackAccount \| null \| undefined \{/.test(stripComments(srcFile("ui/backAccount.ts"))),
    true,
  );
}

{
  // A legacy sign-in is proved on every launch until attributed; for an account, a changed name is the only way a rename reaches the drawer.
  check(
    "a legacy window is always confirmed, an account only when its name moved",
    [
      slot.confirmDue(legacy, null),
      slot.confirmDue(legacy, { name: "ada" }),
      slot.confirmDue(account, { name: "ada" }),
      slot.confirmDue(account, { name: "ada lovelace" }),
      slot.confirmDue(account, null),
      slot.confirmDue(pending, { name: "ada" }),
      slot.confirmDue(null, { name: "ada" }),
    ],
    [true, true, false, true, false, false, false],
  );
}

{
  // Display only, never compared: `http` and `https` are different trust boundaries, so only `https` loses its scheme.
  check(
    "a server is drawn as its host on https and whole otherwise",
    [
      slot.serverLabel("https://app.example"),
      slot.serverLabel("https://app.example:8443"),
      slot.serverLabel("http://127.0.0.1:8787"),
      slot.serverLabel("http://app.example"),
      slot.serverLabel("not an address"),
    ],
    ["app.example", "app.example:8443", "http://127.0.0.1:8787", "http://app.example", "not an address"],
  );
}

{
  const cp = stripComments(srcFile("cp.ts"));
  const loginBody = /export async function login\([\s\S]*?\n\}/.exec(cp)?.[0] ?? "";
  const registerBody = /async function registerOnce\([\s\S]*?\n\}/.exec(cp)?.[0] ?? "";
  report("the two bodies were found", loginBody.length > 0 && registerBody.length > 0, `${loginBody.length} and ${registerBody.length} chars`);
  check(
    "the sign-in describes no device, and the registration after it does",
    [/describeDevice\(\)/.test(loginBody), /describeDevice\(\)/.test(registerBody)],
    [false, true],
  );
  check("the sign-in adopts only what the host bound", /if \(bound\.outcome !== "bound"\) throw/.test(loginBody), true);
  // `ensureDevice` after a sign-in and a mint refused for a missing key can meet; two in flight would register two rows for one computer.
  check("the registration is single-flight", /registering \?\?= registerOnce\(\)/.test(cp), true);
}
