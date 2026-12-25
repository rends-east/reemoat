import { approvalCode, generateStaticKey, keyThumbprint } from "@reemoat/protocol";
import type { AccessChange, AccessPerson, AccessPlan } from "../src/deviceAccess.js";
import type { TrustList } from "../src/trust.js";
import type { DeviceView, DevicesAnswer, MachineVisibility } from "../src/wire.js";
import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

// Which of its owner's devices a machine is shown to and lets in, worked out from what the machine and the server each say. The two
// halves behind it are daemoncheck's and relaycheck's.

process.stdout.write("\nwho a machine is visible to\n");

const { accessMode, accessPeople, accessPlan, applyAccess, codeOf, hiddenMachineText, hiddenText, KeyMovedError, letIn, otherRows } = await import("../src/deviceAccess.js");
const { ApiError } = await import("../src/http.js");

const keyOf = (): string => Buffer.from(generateStaticKey().publicKey).toString("base64url");
const keys = { mac: keyOf(), phone: keyOf(), tablet: keyOf(), script: keyOf(), server: keyOf(), stranger: keyOf() };

const device = (id: string, name: string, publicKey: string | null, over: object = {}) => ({
  id, name, platform: "android", createdAt: 1, revokedAt: null, lastSeenAt: 1, publicKey, current: false, ...over,
});
const people = accessPeople(
  [
    device("dv_phone", "Pixel", keys.phone),
    device("dv_mac", "studio", keys.mac, { platform: "macos", current: true }),
    device("dv_old", "Before keys", null),
    device("dv_gone", "Retired", keyOf(), { revokedAt: 5 }),
    device("dv_tablet", "Tablet", keys.tablet),
  ],
  [
    { id: "ak_script", prefix: "rk_abc", revokedAt: null, publicKey: keys.script },
    { id: "ak_unused", prefix: "rk_def", revokedAt: null, publicKey: null },
    { id: "ak_revoked", prefix: "rk_ghi", revokedAt: 4, publicKey: keyOf() },
  ],
);
check(
  "this device leads, then the rest by name, then the keys a script has used: nothing retired, and no key that reaches nothing",
  people.map((one) => one.ref),
  ["dv_mac", "dv_old", "dv_phone", "dv_tablet", "ak_script"],
);

const row = (id: string, publicKey: string, over: Partial<DeviceView> = {}): DeviceView => ({
  id, publicKey, kind: "device", label: id, platform: null, subject: "u", ref: null, state: "known", firstSeenAt: 1, lastSeenAt: 1, code: null, ...over,
});
const answerOf = (lock: boolean, devices: DeviceView[]): DevicesAnswer => ({ lock, fingerprint: null, you: "k_mac", devices });
const mac = row("k_mac", keys.mac);
const phone = row("k_phone", keys.phone);
const server = row("k_server", keys.server, { kind: "machine", ref: "m_server" });
const stranger = row("k_stranger", keys.stranger);
const all: MachineVisibility = { mode: "all", devices: [], agents: true };
const only = (devices: string[], agents = false): MachineVisibility => ({ mode: "listed", devices, agents });
const kth = (publicKey: string): string => keyThumbprint(publicKey) ?? "";
const person = (ref: string): AccessPerson => people.find((one) => one.ref === ref) as AccessPerson;

const other = { id: "m_server" as never, name: "server", publicKey: keys.server };
/** This device's own list, holding everybody but itself. */
const trust: TrustList = { keys: Object.fromEntries(people.flatMap((one) => (one.self || one.publicKey === null ? [] : [[one.ref, { key: one.publicKey, kind: "device" as const }]]))), later: {} };
const plan = (answer: DevicesAnswer, visibility: MachineVisibility, change: AccessChange, local = true, trusted: TrustList | null = trust): AccessPlan =>
  accessPlan({ answer, visibility, people, machines: [other], trust: trusted, local, change });
const lets = (ref: string): AccessChange => ({ what: "person", ref, on: true, publicKey: person(ref).publicKey ?? "" });

{
  const open = answerOf(false, [mac, phone]);
  const shut = answerOf(true, [mac]);
  const some = answerOf(true, [mac, phone]);
  check(
    "nobody shut out is All my devices; this computer alone is said so on it, and is a list of one from anywhere else",
    [accessMode(open, all, people, true), accessMode(shut, only(["dv_mac"]), people, true), accessMode(shut, only(["dv_mac"]), people, false), accessMode(some, only(["dv_mac", "dv_phone"]), people, true)],
    ["all", "here", "listed", "listed"],
  );
  check(
    "shown to all under a lock turned on by hand is still All my devices, with whoever it does not know drawn out",
    [accessMode(some, all, people, true), letIn(some, all, person("dv_phone")), letIn(some, all, person("dv_tablet")), letIn({ ...some, lockedByHand: true }, all, person("dv_tablet"))],
    ["all", true, false, false],
  );
  const itself = { ...some, lockedByHand: false };
  const unsaid = { ...person("dv_tablet"), approved: false };
  check(
    "under the machine's own lock one said to be the owner's is in before it has come by, and one nobody has said so of is not, nor one standing at the door",
    [letIn(itself, all, person("dv_tablet")), letIn(itself, all, unsaid), letIn({ ...itself, devices: [mac, row("k_tablet", keys.tablet, { state: "pending" })] }, all, person("dv_tablet")), letIn(itself, only(["dv_mac", "dv_tablet"]), person("dv_tablet"))],
    [true, false, false, false],
  );
  check(
    "a list with no lock behind it is none of the three: whoever is signed in could ask to be shown the machine, and would be let in",
    [accessMode(open, only(["dv_mac"]), people, true), accessMode(open, only(["dv_mac"]), people, false)],
    [null, null],
  );
  check(
    "and this computer alone is said only where both halves say it: not while the server shows it to one that waits, or the machine knows another key",
    [
      accessMode(shut, only(["dv_mac", "dv_phone"]), people, true),
      accessMode(some, only(["dv_mac"]), people, true),
      accessMode(shut, only(["dv_mac", "dv_gone"]), people, true),
    ],
    ["listed", "listed", "here"],
  );
  check(
    "being let in takes both halves: the key the machine knows, and the server showing it",
    [
      letIn(some, only(["dv_mac", "dv_phone"]), person("dv_phone")),
      letIn(some, only(["dv_mac"]), person("dv_phone")),
      letIn(shut, only(["dv_mac", "dv_phone"]), person("dv_phone")),
    ],
    [true, false, false],
  );
  check(
    "a device with no key is never in, and the one drawing the screen always is",
    [letIn(open, all, person("dv_old")), letIn(shut, only([]), person("dv_mac"))],
    [false, true],
  );
  check(
    "a key the device has since replaced does not read as the device",
    letIn(answerOf(true, [row("k_stale", keyOf(), { ref: "dv_phone" })]), only(["dv_phone"]), person("dv_phone")),
    false,
  );
  check(
    "while a daemon that does not name its keys is matched by the name it files them under",
    letIn(answerOf(true, [{ ...phone, id: kth(keys.phone), publicKey: undefined } as unknown as DeviceView]), only(["dv_phone"]), person("dv_phone")),
    true,
  );
  check("a row nothing of this account explains is drawn apart, and never this device's", otherRows(answerOf(true, [mac, phone, server, stranger]), people).map((one) => one.id), ["k_server", "k_stranger"]);
}

{
  const open = answerOf(false, [mac, phone, server, stranger]);
  check(
    "Only this computer shuts the lock, puts out everybody else the machine knew or might be told of, and leaves the other machines' agents to its silence",
    plan(open, all, { what: "mode", mode: "here" }),
    { lock: true, localOnly: null, remove: ["k_phone", "k_server", "k_stranger", kth(keys.tablet), kth(keys.script)], approve: [], add: [], patch: { mode: "listed", devices: ["dv_mac"], agents: null } },
  );
  check(
    "Selected devices starts from those that have used it, keeps what the machines had, and refuses only those that never have",
    plan(open, all, { what: "mode", mode: "listed" }),
    { lock: true, localOnly: null, remove: [kth(keys.tablet), kth(keys.script)], approve: [], add: [], patch: { mode: "listed", devices: ["dv_mac", "dv_phone"], agents: true } },
  );
  check(
    "with the lock going on, a linked machine that has not called yet is let in rather than refused on its first message",
    plan(answerOf(false, [mac]), all, { what: "mode", mode: "listed" }).add,
    [{ publicKey: keys.server, name: "server", platform: "", ref: "m_server", kind: "machine" }],
  );
  const joins = (ref: string): object => ({ publicKey: person(ref).publicKey, name: person(ref).name, platform: person(ref).platform ?? "", ref, kind: "device" });
  check(
    "All my devices keeps the lock, and lets in at once those this device already takes as its owner's",
    plan(answerOf(true, [mac, { ...phone, state: "pending" }]), only(["dv_mac"]), { what: "mode", mode: "all" }),
    { lock: null, localOnly: null, remove: [], approve: ["k_phone"], add: [joins("dv_tablet"), joins("ak_script")], patch: { mode: "all" } },
  );
  // The server's `approved` alone, a key swapped under a name it vouched for, or a list with nobody on it: each still waits for its code.
  const others: TrustList = { keys: { dv_phone: { key: keys.stranger, kind: "device" } }, later: {} };
  const widening: AccessChange[] = [{ what: "mode", mode: "all" }, { what: "ask", on: true }];
  check(
    "and nobody on the server's word, however many it says are approved",
    widening.flatMap((change) => [others, { keys: {}, later: {} }].map((list) => (({ approve, add }) => [approve, add.filter((one) => one.kind === "device")])(plan(answerOf(change.what === "mode", [mac, { ...phone, state: "pending" }]), only(["dv_mac"]), change, true, list)))),
    [[[], []], [[], []], [[], []], [[], []]],
  );
  check(
    "a device from before there was a list goes by what the server says, as it always did",
    accessPlan({ answer: answerOf(true, [mac]), visibility: only(["dv_mac"]), people: [person("dv_mac"), person("dv_phone"), { ...person("dv_tablet"), approved: false }], machines: [other], trust: null, local: true, change: { what: "mode", mode: "all" } }).add.map((one) => one.ref),
    ["dv_phone"],
  );
  check("with no lock it has nothing to say to the machine", plan(open, only(["dv_mac"]), { what: "mode", mode: "all" }), {
    lock: null, localOnly: null, remove: [], approve: [], add: [], patch: { mode: "all" },
  });
  check(
    "asking about new devices is the lock alone: on, with the owner's own and the other machines let in, and off",
    [plan(answerOf(false, [mac, phone]), all, { what: "ask", on: true }), plan(answerOf(true, [mac, phone]), all, { what: "ask", on: false })],
    [
      { lock: true, localOnly: null, remove: [], approve: [], add: [joins("dv_tablet"), joins("ak_script"), { publicKey: keys.server, name: "server", platform: "", ref: "m_server", kind: "machine" }], patch: {} },
      { lock: false, localOnly: null, remove: [], approve: [], add: [], patch: {} },
    ],
  );
}

{
  const shut = answerOf(true, [mac]);
  const asking = answerOf(true, [mac, { ...phone, state: "pending" }]);
  check(
    "switching a device on names its key to the machine before it has ever asked, and its id to the server",
    plan(shut, only(["dv_mac"]), lets("dv_phone")),
    { lock: true, localOnly: null, remove: [], approve: [], add: [{ publicKey: keys.phone, name: "Pixel", platform: "android", ref: "dv_phone", kind: "device" }], patch: { mode: "listed", devices: ["dv_mac", "dv_phone"] } },
  );
  check(
    "a press moves what it names and keeps the rest of the list, whether or not this screen or the machine can account for it",
    [
      plan(shut, only(["dv_mac", "dv_tablet", "ak_unread"]), lets("dv_phone")).patch.devices,
      plan(answerOf(true, [mac, phone]), only(["dv_mac", "dv_phone", "ak_unread"]), { what: "person", ref: "dv_phone", on: false }).patch.devices,
      plan(shut, only(["dv_mac", "ak_unread"]), { what: "mode", mode: "here" }).patch.devices,
    ],
    [["dv_mac", "dv_tablet", "ak_unread", "dv_phone"], ["dv_mac", "ak_unread"], ["dv_mac"]],
  );
  const moved = [all, only(["dv_mac"])].map((seen) => {
    try {
      return plan(asking, seen, { what: "person", ref: "dv_phone", on: true, publicKey: keys.stranger });
    } catch (error) {
      return error instanceof KeyMovedError;
    }
  });
  check("a device that holds another key than the one whose code was compared is let in nowhere", moved, [true, true]);
  const older = (id: string): DevicesAnswer => answerOf(true, [mac, { ...phone, id, publicKey: undefined, ref: "dv_phone", state: "pending" } as unknown as DeviceView]);
  check(
    "nor is another key a daemon that names none files under the same device",
    [kth(keys.phone), kth(keys.stranger)].map((id) => plan(older(id), only(["dv_mac"]), lets("dv_phone")).approve),
    [[kth(keys.phone)], []],
  );
  check("one already waiting is approved rather than added again", (({ approve, add }) => [approve, add])(plan(asking, only(["dv_mac"]), lets("dv_phone"))), [["k_phone"], []]);
  check(
    "switching one off puts out that key alone, a grantee's device and a script's being no part of it",
    plan(answerOf(true, [mac, phone, stranger, row("k_script", keys.script)]), only(["dv_mac", "dv_phone", "ak_script"]), { what: "person", ref: "dv_phone", on: false }),
    { lock: true, localOnly: null, remove: ["k_phone"], approve: [], add: [], patch: { mode: "listed", devices: ["dv_mac", "ak_script"] } },
  );
  check(
    "let in where the machine is shown to all, a device is all that moves: no list begins, and nobody else is touched",
    [
      plan(answerOf(true, [mac, phone]), all, lets("dv_tablet")),
      plan(answerOf(true, [mac, { ...phone, state: "pending" }]), all, lets("dv_phone")),
    ],
    [
      { lock: null, localOnly: null, remove: [], approve: [], add: [{ publicKey: keys.tablet, name: "Tablet", platform: "android", ref: "dv_tablet", kind: "device" }], patch: {} },
      { lock: null, localOnly: null, remove: [], approve: ["k_phone"], add: [], patch: {} },
    ],
  );
  check(
    "agents on: the other machines' keys are let in where there is a lock, and there is nothing to let in without one",
    [plan(shut, only(["dv_mac"]), { what: "agents", on: true }), plan(answerOf(false, [mac]), { ...all, agents: false }, { what: "agents", on: true })],
    [
      { lock: null, localOnly: null, remove: [], approve: [], add: [{ publicKey: keys.server, name: "server", platform: "", ref: "m_server", kind: "machine" }], patch: { agents: true } },
      { lock: null, localOnly: null, remove: [], approve: [], add: [], patch: { agents: true } },
    ],
  );
  check(
    "agents off: every linked machine is put out, a device never",
    plan(answerOf(true, [mac, phone, server]), only(["dv_mac", "dv_phone"], true), { what: "agents", on: false }),
    { lock: null, localOnly: null, remove: ["k_server"], approve: [], add: [], patch: { agents: false } },
  );
  // Swept: no press may put out the device that is asking, which would end the channel carrying the answer.
  const changes: AccessChange[] = [
    ...(["here", "listed", "all"] as const).map((mode): AccessChange => ({ what: "mode", mode })),
    ...people.flatMap((one): AccessChange[] => [{ what: "person", ref: one.ref, on: false }, ...(one.publicKey === null ? [] : [lets(one.ref)])]),
    ...[true, false].flatMap((on): AccessChange[] => [{ what: "agents", on }, { what: "ask", on }]),
  ];
  const rows = [mac, phone, server, stranger, { ...phone, id: "k_wait", publicKey: keys.tablet, state: "pending" as const }];
  const plans = [true, false].flatMap((lock) => [all, only(["dv_mac"]), only(["dv_mac", "dv_phone"], true)].flatMap((seen) => changes.map((change) => plan(answerOf(lock, rows), seen, change))));
  report("no press puts out the device it is made on, or leaves it off the server's list", plans.every((one) => !one.remove.includes("k_mac") && !one.remove.includes(kth(keys.mac)) && (one.patch.devices === undefined || one.patch.devices.includes("dv_mac"))), `${String(plans.length)} presses`);
}

// Kept to its own computer: no connection taken from the relay at all, which only a daemon that says `localOnly` can do (Q1.666).
{
  const as = (localOnly: boolean, lock: boolean, devices: DeviceView[]): DevicesAnswer => ({ ...answerOf(lock, devices), localOnly });
  const of = (answer: DevicesAnswer, seen: MachineVisibility, change: AccessChange, local = true): (boolean | null)[] => {
    const made = plan(answer, seen, change, local);
    return [made.lock, made.localOnly];
  };
  const here: AccessChange = { what: "mode", mode: "here" };
  const open = as(false, false, [mac, phone]);
  const shut = as(false, true, [mac]);
  const kept = as(true, true, [mac]);
  check("Only this computer closes it, with the lock", of(open, all, here), [true, true]);
  check("pressed anywhere but on it, it is the lock alone: closing it would shut out whoever pressed", of(open, all, here, false), [true, null]);
  check("closed already, there is nothing to write", of(kept, only(["dv_mac"]), here), [true, null]);
  check(
    "a device switched on opens it, and so does a list",
    [of(kept, only(["dv_mac"]), lets("dv_phone")), of(kept, only(["dv_mac", "dv_phone"]), { what: "mode", mode: "listed" })],
    [[true, false], [true, false]],
  );
  check(
    "the last one switched off closes it, and one of two does not",
    [
      of(as(false, true, [mac, phone]), only(["dv_mac", "dv_phone"]), { what: "person", ref: "dv_phone", on: false }),
      of(as(false, true, [mac, phone]), only(["dv_mac", "dv_phone", "dv_tablet"]), { what: "person", ref: "dv_phone", on: false }),
    ],
    [[true, true], [true, null]],
  );
  check(
    "not while it knows a device this account cannot place, which is somebody else's way in",
    of(as(false, true, [mac, phone, stranger]), only(["dv_mac", "dv_phone"]), { what: "person", ref: "dv_phone", on: false }),
    [true, null],
  );
  check(
    "agents of the owner's other machines come in through the relay: on, they open it, and off, they close it where nobody else is left",
    [
      of(kept, only(["dv_mac"]), { what: "agents", on: true }),
      of(as(false, true, [mac, server]), only(["dv_mac"], true), { what: "agents", on: false }),
      of(as(false, true, [mac, phone, server]), only(["dv_mac", "dv_phone"], true), { what: "agents", on: false }),
      of(open, all, { what: "agents", on: false }),
      of(shut, only(["dv_mac", "dv_phone"], true), { what: "person", ref: "dv_phone", on: false }),
    ],
    [[null, false], [null, true], [null, null], [null, null], [true, null]],
  );
  check("All my devices opens it to the relay again, under the lock it had", of(kept, only(["dv_mac"]), { what: "mode", mode: "all" }), [null, false]);
  check(
    "it says Only this computer where it is closed, or is open to nobody but agents; and a list where it could be closed and is not",
    [
      accessMode(kept, only(["dv_mac"]), people, true),
      accessMode(shut, only(["dv_mac"], true), people, true),
      accessMode(shut, only(["dv_mac"]), people, true),
      accessMode(as(false, true, [mac, stranger]), only(["dv_mac"]), people, true),
    ],
    ["here", "here", "listed", "listed"],
  );
  check("and nobody reads as let in to a machine that takes no connection", letIn(as(true, true, [mac, phone]), only(["dv_mac", "dv_phone"]), person("dv_phone")), false);

  const wrote: unknown[] = [];
  const doors = {
    setDeviceLock: async (...given: unknown[]): Promise<DevicesAnswer> => (wrote.push(["lock", given[0], given[2]]), kept),
    removeDevice: async (id: string): Promise<DevicesAnswer> => (wrote.push(["remove", id]), kept),
    approveDevice: async (): Promise<DevicesAnswer> => kept,
    addDevice: async (): Promise<DevicesAnswer> => (wrote.push(["add"]), kept),
    devices: async (): Promise<DevicesAnswer> => kept,
  };
  const save = async (): Promise<void> => void wrote.push(["server"]);
  await applyAccess(plan(open, all, here), doors, null, save);
  check("it is closed by the first write, before anybody is put out", wrote.slice(0, 2), [["lock", true, true], ["remove", "k_phone"]]);
  wrote.length = 0;
  await applyAccess(plan(kept, only(["dv_mac"]), lets("dv_phone")), doors, null, save);
  check("and opened by the last, once the list and the server both hold whoever it is opened for", wrote, [["lock", true, undefined], ["add"], ["server"], ["lock", true, false]]);
  wrote.length = 0;
  await applyAccess(plan(as(false, true, [mac, server]), only(["dv_mac"], true), { what: "agents", on: false }), doors, null, save);
  check("agents switched off close it too, though the lock was on already", wrote[0], ["lock", true, true]);
}

{
  const done: string[] = [];
  const said = answerOf(true, [mac]);
  const say = (what: string) => async (): Promise<DevicesAnswer> => (done.push(what), said);
  const doors = { setDeviceLock: say("lock"), removeDevice: say("remove"), approveDevice: say("approve"), addDevice: say("add"), devices: say("read") };
  const full: AccessPlan = { lock: true, localOnly: null, remove: ["a"], approve: ["b"], add: [{ publicKey: keys.phone, name: "p", platform: "", ref: null, kind: "device" }], patch: { mode: "listed" } };
  await applyAccess(full, doors, null, async () => void done.push("server"));
  check("the machine closes first and the server is told last", done, ["lock", "remove", "approve", "add", "server"]);
  done.length = 0;
  const widen: AccessPlan = { lock: false, localOnly: null, remove: [], approve: [], add: [], patch: { mode: "all" } };
  await applyAccess(widen, doors, null, async () => void done.push("server"));
  check("and opens last, once the server has said the machine is everybody's", done, ["server", "lock"]);
  done.length = 0;
  const cut = await applyAccess(widen, doors, null, async () => Promise.reject(new Error("unreachable"))).then(() => "went on", () => "stopped");
  check("so a server out of reach leaves the lock on", [cut, done], ["stopped", []]);
  await applyAccess({ lock: null, localOnly: null, remove: [], approve: [], add: [], patch: { agents: true } }, doors, null, async () => void done.push("server"));
  check("a press the machine has no part in still answers with its list", done, ["server", "read"]);
  done.length = 0;
  const older = { ...doors, addDevice: async () => Promise.reject(new ApiError(404, "http_404", "Not Found")) };
  await applyAccess(full, older, null, async () => void done.push("server"));
  check("a daemon with no such route is told nothing, and the server still shows the device the machine it can then ask", done, ["lock", "remove", "approve", "server"]);
  const refused = await applyAccess(full, { ...doors, addDevice: async () => Promise.reject(new ApiError(400, "invalid_device", "no")) }, null, async () => void done.push("late")).then(() => "went on", () => "stopped");
  check("while a refusal stops it before the server hears", [refused, done.includes("late")], ["stopped", false]);
}

{
  check("the code compared is the one the other screen draws of its own key", [codeOf(keys.phone), codeOf(null), codeOf("short")], [approvalCode(new Uint8Array(Buffer.from(keys.phone, "base64url"))), null, null]);
  check("one hidden machine is named, several are counted", [hiddenText([{ name: "studio" }]), hiddenText([{ name: "a" }, { name: "b" }])], ["studio is hidden from this device.", "2 machines are hidden from this device."]);
  check("a chat left open names the machine it is hidden on, and says nothing of one that is gone", [hiddenMachineText([{ id: "m_a", name: "studio" }], "m_a"), hiddenMachineText([{ id: "m_a", name: "studio" }], "m_b")], ["studio is hidden from this device.", null]);
  check("on both screens that can be left open", ["ui/SessionView.tsx", "ui/board/TaskScreen.tsx"].map((file) => /hiddenMachineText\(state\.hidden, (?:sessionRef\.)?machineId\) \?\? "That machine is no longer granted to you\."/.test(stripComments(srcFile(file)))), [true, true]);
  const devices = stripComments(srcFile("ui/settings/DevicesSection.tsx"));
  check("which this device shows under Devices, since a machine it is not shown has no screen to show it on", /const code = codeOf\(nativeBoot\(\)\?\.devicePublicKey \?\? null\);/.test(devices) && /value=\{code\} mono/.test(devices), true);

  const store = stripComments(srcFile("store.ts"));
  const create = /private async createForThisComputer\([\s\S]*?\n  \}/.exec(store)?.[0] ?? "";
  check(
    "a computer the app sets up is created for this device alone, once the server knows which device that is",
    [(create.match(/cp\.createMachine\([a-z]+, \{ private: true \}\)/g) ?? []).length, (create.match(/cp\.createMachine\(/g) ?? []).length, create.indexOf("await this.ensureDevice();") < create.indexOf("cp.createMachine(")],
    [2, 2, true],
  );
  const changing = /async changeAccess\([\s\S]*?\n  \}/.exec(store)?.[0] ?? "";
  check(
    "closing is proved over the direct connection before anything is written, and asked of this computer's machine alone",
    [changing.indexOf("this.reachedDirectly(connection)") !== -1 && changing.indexOf("this.reachedDirectly(connection)") < changing.indexOf("applyAccess("), changing.includes("const local = this.snapshot.localMachineId === id;")],
    [true, true],
  );
  const direct = /private async reachedDirectly\([\s\S]*?\n  \}/.exec(store)?.[0] ?? "";
  check(
    "which turns on a direct connection somebody had off, and puts it back where the computer still did not answer",
    [direct.indexOf("setLocalOff(connection.id, false)") < direct.indexOf("await this.probe(connection)"), /if \(!connection\.isDirect\(\)\) setLocalOff\(connection\.id, off\);/.test(direct)],
    [true, true],
  );
  const vouching = /private async vouchHere\([\s\S]*?\n  \}/.exec(store)?.[0] ?? "";
  check(
    "a computer set up for this device alone is closed from the start, and one set up again for more keeps its way in",
    /const alone = held\.devices\.length <= 1 && !held\.agents && \(await this\.reachedDirectly\(connection\)\);/.test(vouching),
    true,
  );
  const direction = /function LocalPath\([\s\S]*?\n\}\n/.exec(stripComments(srcFile("ui/settings/MachineSection.tsx")))?.[0] ?? "";
  check("while it is closed its direct connection is on and stays on", [/on=\{here && \(only \|\| !off\)\}/.test(direction), /disabled=\{!here \|\| only\}/.test(direction)], [true, true]);
  const read = /private async readMachines\(\)[\s\S]*?\n  \}/.exec(store)?.[0] ?? "";
  check(
    "and only the machine this computer itself runs is asked back, never another that is hidden",
    [/const here = this\.announcedMachine \?\? this\.snapshot\.localMachineId;/.test(read), /cp\.showMachineHere\(here\)/.test(read), (store.match(/showMachineHere/g) ?? []).length],
    [true, true, 1],
  );
  check("a server too busy to show it fails the listing, which would otherwise wipe what this computer keeps of its own machine", /error\.code === "device_required"\) return listing;\s+throw error;/.test(read), true);
  const boot = /\n  async bootstrap\([\s\S]*?\n  \}\n/.exec(store)?.[0] ?? "";
  check(
    "a sign-in with no device yet drops nothing on its first listing, and is asked again once it has one and before this computer is set up",
    [
      /unplaced = hidden\.length > 0 && !this\.devicePlaced\(\);\s+if \(unplaced\) \{[\s\S]{0,200}?\} else \{\s+this\.records = machines;/.test(boot),
      /await this\.ensureDevice\(\);\s+if \(unplaced\) await this\.listMachines\(this\.epoch\);\s+await this\.beginSetUp\(\);/.test(boot),
    ],
    [true, true],
  );
  const press = /async changeAccess\([\s\S]*?\n  \}/.exec(store)?.[0] ?? "";
  check(
    "a press is worked out from what the machine, the account and the server say now, and an answer asked before it cannot undo it",
    [
      /Promise\.all\(\[daemon\.devices\(\), this\.accessPeople\(\), cp\.machines\(\)\]\)/.test(press) && press.indexOf("Promise.all") < press.indexOf("applyAccess("),
      press.indexOf("cp.saveVisibility(") < press.indexOf("this.listingLanded = this.listingAsked;") && press.indexOf("this.listingLanded = this.listingAsked;") < press.indexOf("noteVisibility("),
      /cp\.myKeys\(\)\]\)/.test(store),
    ],
    [true, true, true],
  );
  const access = stripComments(srcFile("ui/settings/MachineDevicesSection.tsx"));
  check(
    "and one that failed says so until another is made, with itself to press again",
    [(access.match(/setFailed\(null\)/g) ?? []).length, /onClick=\{\(\) => void onChange\(failed\.change\)\}/.test(stripComments(srcFile("ui/settings/VisibleTo.tsx")))],
    [1, true],
  );
  check(
    "the lock and the server's list are drawn as one reading, and a list changed elsewhere has the lock read again with it",
    [/setAnswer\(next\);\s+setSeen\(beside\);/.test(access), /visibility=\{seen\}/.test(access), /asking\.current \+= 1;\s+const count/.test(access), /readFor\.current = listKey;\s+ask\(\);\s+\}, \[listKey\]\);/.test(access)],
    [true, true, true, true],
  );
  const chooser = stripComments(srcFile("ui/settings/VisibleTo.tsx"));
  check(
    "each choice says what it means in the menu and, once made, under the row",
    [/label: MODE_LABEL\[value\], description: modeMeans\(value, answer\.lock\)/.test(chooser), /subline=\{shown === null \? "[^"]+" : modeMeans\(shown, answer\.lock\)\}/.test(chooser), /<Group title=\{WHO_CAN_OPEN\}>/.test(chooser)],
    [true, true, true],
  );
  const drawn = ["ui/SessionBrowser.tsx", "ui/AppShell.tsx", "ui/NewSession.tsx"].map((file) => /<HiddenHere hidden=\{(?:state\.)?hidden\}/.test(stripComments(srcFile(file))));
  check("no list says there are no machines while there is one it is not shown", drawn, [true, true, true]);
}
