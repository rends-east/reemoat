import { readFileSync, readdirSync } from "node:fs";
import { check, report } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe machine limit\n");
{
  const {
    HARD_MACHINE_CEILING,
    machineBadgeText,
    machineLimitChangeNotice,
    machineLimitProblem,
    machineQuota,
    machineQuotaNotice,
    mayAddMachine,
  } = await import("../src/quota.js");

  const me = (over: Record<string, unknown>): never =>
    ({ id: "u_1", name: "ada", isAdmin: false, ...over }) as never;

  const CASES: { what: string; me: never | null; kind: string; may: boolean }[] = [
    { what: "no `me` at all", me: null, kind: "unknown", may: true },
    { what: "a control plane that predates the field", me: me({}), kind: "unknown", may: true },
    { what: "an explicit no-limit", me: me({ machineCount: 2, machineLimit: null }), kind: "unknown", may: true },
    {
      what: "room to spare",
      me: me({ machineCount: 0, machineLimit: 2, canAddMachine: true }),
      kind: "room",
      may: true,
    },
    {
      what: "one slot left",
      me: me({ machineCount: 1, machineLimit: 2, canAddMachine: true }),
      kind: "room",
      may: true,
    },
    {
      what: "exactly at the limit",
      me: me({ machineCount: 2, machineLimit: 2, canAddMachine: false }),
      kind: "full",
      may: false,
    },
    {
      what: "past it, which is what a lowering looks like",
      me: me({ machineCount: 3, machineLimit: 2, canAddMachine: false }),
      kind: "full",
      may: false,
    },
    {
      what: "a limit of zero and nothing owned",
      me: me({ machineCount: 0, machineLimit: 0, canAddMachine: false }),
      kind: "none",
      may: false,
    },
    {
      what: "a limit of zero lowered onto machines they had",
      me: me({ machineCount: 1, machineLimit: 0, canAddMachine: false }),
      kind: "none",
      may: false,
    },
  ];

  for (const one of CASES) {
    check(`${one.what}: kind`, machineQuota(one.me).kind, one.kind);
    check(`${one.what}: may add`, mayAddMachine(one.me), one.may);
  }

  // Over a generated cross-product, not `CASES`: every entry there agrees with itself, so the property could not fail on it.
  for (const machineCount of [0, 1, 2, 3]) {
    for (const machineLimit of [undefined, null, 0, 1, 2, 5]) {
      for (const canAddMachine of [undefined, true, false]) {
        const subject = me({ machineCount, machineLimit, canAddMachine });
        report(
          `a sentence is drawn exactly where the door is not (${machineCount}/${String(machineLimit)}/${String(canAddMachine)})`,
          (machineQuotaNotice(subject) === null) === mayAddMachine(subject),
          `notice ${machineQuotaNotice(subject) === null ? "null" : "sentence"} / may ${mayAddMachine(subject)}`,
        );
      }
    }
  }

  check(
    "`canAddMachine` decides, not the two numbers beside it",
    mayAddMachine(me({ machineCount: 0, machineLimit: 5, canAddMachine: false })),
    false,
  );

  const noticeOf = (over: Record<string, unknown>): string => machineQuotaNotice(me(over)) ?? "";
  report(
    "a fresh account on a closed instance is told what to ask for",
    noticeOf({ machineCount: 0, machineLimit: 0 }).includes("Ask for it to be raised"),
    noticeOf({ machineCount: 0, machineLimit: 0 }),
  );
  report(
    "and one whose machines just went dark is told they went dark",
    noticeOf({ machineCount: 2, machineLimit: 0 }).includes("your machines are off"),
    noticeOf({ machineCount: 2, machineLimit: 0 }),
  );
  report(
    "at the limit, the count is in the sentence",
    noticeOf({ machineCount: 2, machineLimit: 2 }).includes("All 2 machines in use"),
    noticeOf({ machineCount: 2, machineLimit: 2 }),
  );
  report(
    "over it, one machine is singular",
    noticeOf({ machineCount: 3, machineLimit: 2 }).includes("newest one is off"),
    noticeOf({ machineCount: 3, machineLimit: 2 }),
  );
  report(
    "and two are plural",
    noticeOf({ machineCount: 4, machineLimit: 2 }).includes("newest 2 are off"),
    noticeOf({ machineCount: 4, machineLimit: 2 }),
  );
  for (const [count, limit] of [[0, 0], [2, 0], [2, 2], [3, 2], [4, 2], [0, 5]] as const) {
    const text = noticeOf({ machineCount: count, machineLimit: limit, canAddMachine: false });
    report(`the notice for ${count}/${limit} is at most 14 words`, text.split(/\s+/).length <= 14, text);
  }

  check("raising costs nothing and asks nothing", machineLimitChangeNotice("ada", 3, 5), null);
  check("nor does setting it to what it already is", machineLimitChangeNotice("ada", 3, 3), null);
  check("nor does zero when they own nothing", machineLimitChangeNotice("ada", 0, 0), null);
  report(
    "lowering onto two machines says two, and says they come back",
    (machineLimitChangeNotice("ada", 3, 1) ?? "").includes("newest 2 working") &&
      (machineLimitChangeNotice("ada", 3, 1) ?? "").includes("brings them back"),
    machineLimitChangeNotice("ada", 3, 1) ?? "(null)",
  );
  report(
    "and onto one says one",
    (machineLimitChangeNotice("ada", 2, 1) ?? "").includes("newest one working"),
    machineLimitChangeNotice("ada", 2, 1) ?? "(null)",
  );
  // Fourteen whitespace-separated words is the confirmation cap, so a dash counts as one.
  {
    const { fleetMachineLimitNotice } = await import("../src/quota.js");
    const wordCount = (text: string): number => text.trim().split(/\s+/).length;
    check("lowering onto two machines is at the fourteen-word cap", wordCount(machineLimitChangeNotice("ada", 3, 1) ?? ""), 14);
    check("and onto one", wordCount(machineLimitChangeNotice("ada", 2, 1) ?? ""), 14);
    check("the fleet line is at the fourteen-word cap", wordCount(fleetMachineLimitNotice("50", "5") ?? ""), 14);
    check("and names only the value being set", /from 50/.test(fleetMachineLimitNotice("50", "5") ?? ""), false);
    check("with the closing arm under it", wordCount(fleetMachineLimitNotice("50", "0") ?? "") <= 14, true);
  }

  check("empty is legal — it hands the value back to the default", machineLimitProblem(""), null);
  check("and so is a field holding only a space", machineLimitProblem("   "), null);
  // Zero is the value the feature exists for, and a truthiness test would refuse it.
  check("zero is legal", machineLimitProblem("0"), null);
  check("and so is the ceiling itself", machineLimitProblem(String(HARD_MACHINE_CEILING)), null);
  for (const bad of ["-1", "2.5", "abc", "5 machines"]) {
    report(`"${bad}" is refused`, machineLimitProblem(bad) !== null, String(machineLimitProblem(bad)));
  }
  report(
    "and one past the ceiling names it",
    (machineLimitProblem(String(HARD_MACHINE_CEILING + 1)) ?? "").includes(String(HARD_MACHINE_CEILING)),
    String(machineLimitProblem(String(HARD_MACHINE_CEILING + 1))),
  );

  check("over the limit outranks not enrolled", machineBadgeText({ overLimit: true, enrolled: false }), "over the limit");
  check("and is the only badge when it applies", machineBadgeText({ overLimit: true, enrolled: true }), "over the limit");
  check("otherwise not-enrolled still draws", machineBadgeText({ overLimit: false, enrolled: false }), "not enrolled");
  check("and an ordinary machine draws nothing", machineBadgeText({ overLimit: false, enrolled: true }), null);
  // A banned owner outranks the limit: retiring a machine does nothing for it, so naming the limit would send the reader to the wrong act.
  check(
    "a banned owner outranks the limit",
    machineBadgeText({ overLimit: true, ownerDisabled: true, enrolled: true }),
    "owner disabled",
  );
  check(
    "and an absent field degrades to not-banned",
    machineBadgeText({ overLimit: false, enrolled: true }),
    null,
  );

  const machinesTs = readFileSync(new URL("../../control-plane/src/machines.ts", import.meta.url), "utf8");
  check(
    "the mirrored ceiling is the one `machines.ts` declares",
    Number(/MAX_MACHINES_PER_USER = (\d+)/.exec(machinesTs)?.[1]),
    HARD_MACHINE_CEILING,
  );

  // Each door asks the shared predicate, never the two numbers nor the machine list's length, which also counts machines granted to you.
  const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

  {
    // `enrolledBy` is the only disclosure that somebody else enrolled a machine for you, so a client drawing nothing hides it.
    {
      const { enrolledByText } = await import("../src/wire.js");
      // `null` (unknown) and `undefined` (an older control plane) are both silence: the one place two absences may collapse.
      check("nobody is named where the reader enrolled it themselves", enrolledByText(null), null);
      check("nor on a control plane that predates the field", enrolledByText(undefined), null);
      check("nor on an empty name, which would otherwise draw a sentence with nobody in it", enrolledByText(""), null);
      check("somebody else's code names them", enrolledByText("casey"), "Enrolled by casey");
      check("a provisioning key is named as one", enrolledByText("a provisioning key"), "Enrolled by a provisioning key");
      check("and so is an account that has gone since", enrolledByText("a deleted account"), "Enrolled by a deleted account");
      check(
        "a machine enrolled before this was recorded says so rather than nothing",
        enrolledByText("somebody this control plane did not record"),
        "Enrolled by somebody this control plane did not record",
      );
      check("the fragment carries no punctuation of its own", /[.!?]$/.test(enrolledByText("casey") ?? ""), false);
    }
  }

  {
    const cpSrc = strip(readFileSync(new URL("../src/cp.ts", import.meta.url), "utf8"));
    check(
      "and cp.ts exports neither",
      [/export (?:async )?function adminUserKeys\b/.test(cpSrc), /export (?:async )?function adminRevokeKey\b/.test(cpSrc)],
      [false, false],
    );
    check("nor declares a keys count on the fleet row", /^\s*keys\?: number;/m.test(cpSrc), false);
  }

}

process.stdout.write("\na re-probe is not the host going away, and asking is not failing\n");
{
  const { reachText, OFFLINE_TEXT } = await import("../src/ui/bits.js");

  // Reasons come from `OFFLINE_TEXT`'s keys, never re-typed: a hand list cannot notice the table growing.
  const REASONS = [null, ...(Object.keys(OFFLINE_TEXT) as (keyof typeof OFFLINE_TEXT)[])];
  const phrases = (["unknown", "probing", "online", "offline"] as const).flatMap((reach) =>
    REASONS.map((reason) => reachText(reach, reason)),
  );
  check("the sweep found every reach and every reason", phrases.length, 4 * (Object.keys(OFFLINE_TEXT).length + 1));
  report(
    "and the table it swept is the shipped one",
    Object.keys(OFFLINE_TEXT).length > 0,
    `${String(Object.keys(OFFLINE_TEXT).length)} reasons`,
  );
  check("and none of them is punctuation standing in for a phrase", phrases.filter((one) => !/[a-z]/.test(one)), []);
  check(
    "the four reaches read as the four things they are",
    [reachText("online", null), reachText("probing", null), reachText("unknown", null), reachText("offline", "over_limit")],
    ["online", "probing…", "not checked yet", "over the machine limit"],
  );
  check("and the one that keeps an ellipsis has a word in front of it", /^probing…$/.test(reachText("probing", null)), true);

  {
    const bits = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
    const start = bits.indexOf("export function NotReachable(");
    const body = start < 0 ? "" : bits.slice(start, bits.indexOf("\nexport ", start + 1));
    check(
      "the one place the sentence lives composes it through reachText",
      /\{machine\.name\} is not reachable right now — \{reachText\(machine\.reach, machine\.offlineReason\)\}/.test(body),
      true,
    );
    check("and the full stop is the default ending", /tail = "\."/.test(body), true);
  }

  // Exactly one of the two is announced: a failure happened, while an absence is what the reader just did.
  {
    const bits = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
    const emptyAt = bits.indexOf("export function Empty(");
    const empty = emptyAt < 0 ? "" : bits.slice(emptyAt, bits.indexOf("\n}\n", emptyAt));
    // Guarded on the index: a slice from -1 returns the tail, and every negative below would pass on it.
    check("the primitive was found", emptyAt >= 0, true);
    check("only a failure is announced", /role=\{failed \? "status" : undefined\}/.test(empty), true);
    check("and there is no second way to announce one", (empty.match(/role=/g) ?? []).length, 1);
    check(
      "an absence with nothing to do about it is the same paragraph it always was",
      /if \(!failed && action === undefined\) \{\s*return <p className="px-4 py-6 text-center text-sm text-muted">\{children\}<\/p>;/.test(empty),
      true,
    );
    check("and it takes this app's failure glyph rather than a colour", /\{failed && \(\s*<Icon as=\{AlertTriangle\}/.test(empty), true);
    // `action` is gated on itself alone, never inside the `failed` branch: an absence can have a next move too.
    check(
      "a way out is offered on its own terms rather than only on a failure",
      /\{action !== undefined && <div className="mt-3 flex justify-center">\{action\}<\/div>\}/.test(empty),
      true,
    );
  }

}

process.stdout.write("\nsaving a credential while a chat is open\n");
{
  const { credentialToast } = await import("../src/ui/settings/AgentsPanel.js");

  check("one chat is singular", credentialToast(false, 1), "Saved. 1 chat is restarting to pick it up.");
  check("and several are not", credentialToast(false, 3), "Saved. 3 chats are restarting to pick it up.");
  check("removing says removed", credentialToast(true, 2), "Removed. 2 chats are restarting without it.");
  check("nothing to restart keeps the old sentence", credentialToast(false, 0), "Saved. Checking whether it works…");
  check("and a removal with nothing to relaunch ends there", credentialToast(true, 0), "Removed.");
  check("and a daemon that does not say is not read as zero", credentialToast(false, undefined), "Saved. Checking whether it works…");
}

process.stdout.write("\na sign-in that is not offered\n");
{
  const panel = stripComments(readFileSync(new URL("../src/ui/settings/AgentsPanel.tsx", import.meta.url), "utf8"));
  const { stanceLine, osName } = await import("../src/ui/agentCard.js");

  // The system's name comes from the daemon: the refusal covers every BSD, and a hardcoded macOS would be false on FreeBSD.
  check("the sentence names the system", stanceLine({ id: "claude" }, "signed_out", false, "darwin"), "macOS can't run Claude Code's own sign-in, so a saved key is the only way in.");
  check("and a different BSD gets its own name", osName("freebsd"), "FreeBSD");
  check("while a daemon that does not say names nothing", osName(undefined), "This machine");
  check("a wizard that can run says nothing at all", stanceLine({ id: "claude" }, "signed_out", true, "darwin"), null);
  // `installable` picks which of two true sentences the not-installed arm draws; the panel passes the `canInstall` conjunction, not `installable` alone.
  const installDecision = /const canInstall = agent\.installable === true && !noInstallRoute;/.test(panel);
  check(
    "and the panel passes the platform through, and whether it can install",
    [/stanceLine\(agent, stance, canSignIn, os, canInstall\)/.test(panel), installDecision],
    [true, true],
  );
  check(
    "an older daemon that sends no such field keeps the sentence it always had",
    [
      stanceLine({ id: "claude" }, "not_installed", false, "darwin"),
      stanceLine({ id: "claude" }, "not_installed", false, "darwin", true),
    ],
    [
      "Claude Code isn't installed. Install it on the machine itself.",
      "Claude Code isn't installed on this machine.",
    ],
  );

  {
    // The slot's editable arm is its form; the saved-key row that nothing typed can help carries no command.
    const slot = panel.slice(panel.indexOf("function CredentialSlot("), panel.indexOf("function loginKey("));
    const savedRow = slot.slice(slot.indexOf("if (!editable) {"), slot.indexOf("<form"));
    check(
      "the command is rendered inside the credential slot, on its form and never on a saved key's row",
      [savedRow.length > 0, /howTo !== null && <CommandLine/.test(slot.slice(slot.indexOf("<form"))), /CommandLine/.test(savedRow)],
      [true, true, false],
    );
  }
  check("and only on the slot that command actually fills", /slot\.envName === "CLAUDE_CODE_OAUTH_TOKEN"/.test(panel), true);
  check("and only where the wizard cannot run", /login\.blocked === "interactive_pty"/.test(panel), true);
  check("naming the command the CLI really has", /"claude setup-token"/.test(panel), true);
  const commandLine = stripComments(readFileSync(new URL("../src/ui/CommandLine.tsx", import.meta.url), "utf8"));
  check("the copy control is a sibling of the field, not an overlay on it", /items-stretch/.test(commandLine), true);
  check("so it cannot be positioned out of the box it belongs to", /absolute top-/.test(commandLine), false);
  check("the button is still gated on supported, not on the reason", /login\.supported && agent\.available/.test(panel), true);

  {
    const bits = readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8");
    const { FIELD } = await import("../src/ui/bits.js");
    check("the field constant states its height", /\bmin-h-9\b/.test(FIELD), true);
    check("and carries no padding for a caller to lose to", /\bpy-\d/.test(FIELD), false);
    check("and no touch override: a field is 36 under a thumb", /pointer:coarse/.test(FIELD), false);
    check("and no second field constant to drift from it", /FIELD_SM/.test(bits), false);

    check("the key field uses the standard one", /\$\{FIELD\} min-w-0 flex-1 font-mono/.test(panel), true);
  {
    const withFields = readdirSync(new URL("../src/ui/settings/", import.meta.url))
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => readFileSync(new URL(`../src/ui/settings/${f}`, import.meta.url), "utf8"));
    const offenders = withFields.filter((src) => /\$\{FIELD\}[^`]*\bpy-\d/.test(src)).length;
    report("no screen composes FIELD with a padding that cannot win", offenders === 0, `${withFields.length} files scanned`);
  }
    check("the command box states the same height", /flex min-h-9 items-stretch/.test(commandLine), true);
    check(
      "and the same floor, so the two cannot drift",
      [/\[@media\(pointer:coarse\)\]:min-h-11/.test(panel), /\[@media\(pointer:coarse\)\]:min-h-11/.test(commandLine)],
      [true, true],
    );
  }
  check("and its width is left alone", /max-w-80/.test(panel), false);

  check("the field and Save sit closer", /<div className="flex gap-2">\s*<input/.test(panel), true);
  check("with Save wide enough to hold its label", /min-w-20/.test(panel), true);
}

// It clears the key and relaunches the agent's open chats, so it is Destroy something's control, not a ghost ✕ (design-system.md).
process.stdout.write("\nremoving a saved key asks first\n");
{
  const panel = stripComments(readFileSync(new URL("../src/ui/settings/AgentsPanel.tsx", import.meta.url), "utf8"));
  const slot = panel.slice(panel.indexOf("function CredentialSlot("), panel.indexOf("function loginKey("));
  const asks = slot.indexOf("<TwoStep");
  const twoStep = asks < 0 ? "" : slot.slice(asks, asks + slot.slice(asks).search(/^\s*\/>/m));
  const savedRow = slot.slice(slot.indexOf("if (!editable) {"), slot.indexOf("<form"));
  const form = slot.slice(slot.indexOf("<form"));
  check("the slot and its one confirmation were found", [slot.length > 0, twoStep.length > 0, (slot.match(/<TwoStep\b/g) ?? []).length], [true, true, 1]);
  check("no icon button is left to remove a key in one tap", [/<IconButton\b/.test(slot), /icon=\{X\}/.test(panel)], [false, false]);
  check(
    "the act is the primitive's danger act, named for the key, and waits on the daemon",
    [
      /act=\{\{ label: "Remove", danger: true, icon: Trash2, ariaLabel: `Remove the \$\{label\.name\}` \}\}/.test(twoStep),
      /onAct=\{remove\}/.test(twoStep),
      /disabled=\{busy \|\| daemon === undefined\}/.test(twoStep),
      /question=\{<>Remove the \{label\.name\} from this machine\?<\/>\}/.test(twoStep),
      /consequence=\{`Open \$\{harnessName\(agent\)\} chats restart without it\.`\}/.test(twoStep),
    ],
    [true, true, true, true, true],
  );
  check(
    "and the removal holds the slot's busy, so Save is refused while it is out",
    /const remove = \(\): Promise<void> \| undefined => \{\s*if \(daemon === undefined\) return undefined;\s*setBusy\(true\);\s*return daemon\s*\.clearCredential\(agent\.id, slot\.envName\)[\s\S]*?\.finally\(\(\) => setBusy\(false\)\);\s*\};/.test(slot),
    true,
  );
  check(
    "on the form, a danger row of its own under the field, never beside Save",
    [
      /removal\(\s*<DangerRow label=\{`Remove the \$\{label\.name\}`\} icon=\{Trash2\} disabled=\{busy\} onClick=\{\(\) => setConfirming\(true\)\} \/>/.test(form),
      form.indexOf("removal(") > form.indexOf("</Field>"),
    ],
    [true, true],
  );
  check(
    "on a saved key's row, a danger button that names the key, and armed the question spans the row",
    [
      /<DangerButton\s+icon=\{Trash2\}\s+size="sm"\s+ariaLabel=\{`Remove the \$\{label\.name\}`\}\s+disabled=\{busy\}\s+onClick=\{\(\) => setConfirming\(true\)\}\s*>/.test(savedRow),
      /if \(confirming\) \{\s*return \(\s*<tr[^>]*>\s*<td colSpan=\{2\} className=\{TD\}>\s*\{removal\(null\)\}/.test(savedRow),
    ],
    [true, true],
  );
  check(
    "whose table fixes its columns, so an armed row reflows nothing under it",
    /<table className=\{`\$\{TABLE\} table-fixed`\}>\s*<colgroup>\s*<col \/>\s*<col className="w-32" \/>\s*<\/colgroup>/.test(panel),
    true,
  );
  const bits = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
  const list = stripComments(readFileSync(new URL("../src/ui/kit/List.tsx", import.meta.url), "utf8"));
  const heights = stripComments(readFileSync(new URL("../../ui/src/controlSize.tsx", import.meta.url), "utf8"));
  const sm = /\bsm: "([^"]*)"/.exec(heights.slice(heights.indexOf("export const CONTROL_H")))?.[1] ?? "";
  const control = /export const CONTROL = "([^"]*)";/.exec(bits)?.[1] ?? "";
  const dangerRow = list.slice(list.indexOf("export function DangerRow("), list.indexOf("export const TWO_STEP_ROW"));
  check(
    "and both rests are one height under a finger as under a mouse (the finger hits a pad)",
    [/pointer:coarse/.test(sm), /pointer:coarse/.test(control), /\$\{CONTROL\}/.test(dangerRow)],
    [false, false, true],
  );
}

process.stdout.write("\nimporting a codebase\n");
{
  const client = stripComments(readFileSync(new URL("../src/daemon.ts", import.meta.url), "utf8"));

  check(
    "with the probe carrying no body of its own",
    /await this\.machine\.request\("\/fs\/import", \{ method: "POST" \}\)/.test(client),
    true,
  );

  {
    const { safeMemberPath } = await import("../../../src/archive.js");
    // `safeMemberPath` refuses a whole archive with a `.git` member, so the skill must say to exclude it.
    check("the extractor refuses .git", safeMemberPath("app/.git/config").ok, false);
  }
}
