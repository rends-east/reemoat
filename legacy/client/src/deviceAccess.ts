import { approvalCode, drawable, keyThumbprint } from "@reemoat/protocol";
import { fromBase64Url } from "./e2ee";
import { meansRouteAbsent } from "./http";
import type { MachineId } from "./ids";
import type { TrustList } from "./trust";
import type { DeviceRecord, DeviceView, DevicesAnswer, MachineVisibility, Scope } from "./wire";

// What the screen over a machine's device list says, as functions a driver can assert without a DOM (Q1.655).

/** A device names itself, so one that said nothing still needs words; a linked machine is never called a device. */
export function deviceName(device: Pick<DeviceView, "label" | "kind">): string {
  if (device.label !== null && device.label.length > 0) return device.label;
  return device.kind === "machine" ? "A linked machine" : "Unnamed device";
}

export interface DeviceRows {
  waiting: DeviceView[];
  known: DeviceView[];
}

/** Waiting rows exist only under the lock: with it off nothing waits on anybody, and a leftover row is let in at its next dial. */
export function deviceRows(answer: DevicesAnswer): DeviceRows {
  return {
    waiting: answer.lock ? answer.devices.filter((device) => device.state === "pending") : [],
    known: answer.devices.filter((device) => device.state === "known"),
  };
}

/** The row's own trailing word, or null where there is nothing to wait for. */
export function waitingText(count: number): string | null {
  if (count <= 0) return null;
  return count === 1 ? "1 waiting" : `${String(count)} waiting`;
}

/** Letting a device in is a machine admin's act, so nobody else is told that one is waiting. */
export function mayLetIn(machine: { scopes: readonly Scope[] }): boolean {
  return machine.scopes.includes("machine:admin");
}

/** The first machine, in the list's order, with a device waiting that this account may let in. */
export function waitingMachine(
  machines: readonly { id: MachineId; scopes: readonly Scope[] }[],
  waiting: ReadonlyMap<MachineId, number>,
): MachineId | null {
  return machines.find((machine) => (waiting.get(machine.id) ?? 0) > 0 && mayLetIn(machine))?.id ?? null;
}

/** Removing the device that is asking would end the channel carrying the answer, and the machine refuses it. */
export function removable(device: Pick<DeviceView, "id">, you: string | null): boolean {
  return you === null || device.id !== you;
}

// Who a machine is shown to and who it lets in, as one choice: the server's list and the machine's own lock (Q1.665).

/** `here` is this computer's alone: only the machine an app runs on can be kept to the device drawing the screen. */
export type AccessMode = "here" | "listed" | "all";

/** One of the account's own devices, or an API key a script holds, as the server names it. */
export interface AccessPerson {
  ref: string;
  name: string;
  platform: string | null;
  /** Null while it holds no key: nothing could let it in. */
  publicKey: string | null;
  kind: "device" | "key";
  /** The device drawing this, which can never put itself out. */
  self: boolean;
  /** Said to be the owner's from one of their devices; true where the server asks nobody (Q1.668). */
  approved: boolean;
  lastSeenAt: number | null;
}

export interface OtherMachine {
  id: MachineId;
  name: string;
  publicKey: string;
}

/** What waits on the other screen: the code of a key somebody is about to let in, or null for one this build cannot read. */
export function codeOf(publicKey: string | null): string | null {
  const bytes = publicKey === null ? null : fromBase64Url(publicKey);
  return bytes === null || bytes.length !== 32 ? null : approvalCode(bytes);
}

/** As a name may stand beside a code compared by eye: the asker chose it, and the server hands it on as it came (Q1.656). */
export function shownName(name: string, fallback: string): string {
  return drawable(name, 128) ?? fallback;
}

/** This device first, then devices by name, then keys. A retired one is nobody, and a key that never reached a machine holds none to let in. */
export function accessPeople(
  devices: readonly DeviceRecord[],
  keys: readonly { id: string; prefix: string; revokedAt: number | null; lastUsedAt?: number | null; publicKey?: string | null; approved?: boolean }[],
): AccessPerson[] {
  const own = devices
    .filter((device) => device.revokedAt === null)
    .map((device): AccessPerson => ({
      ref: device.id,
      name: shownName(device.name, "Unnamed device"),
      platform: device.platform,
      publicKey: device.publicKey ?? null,
      kind: "device",
      self: device.current,
      approved: device.approved !== false,
      lastSeenAt: device.lastSeenAt,
    }))
    .sort((a, b) => Number(b.self) - Number(a.self) || a.name.localeCompare(b.name));
  const scripts = keys
    .filter((key) => key.revokedAt === null && typeof key.publicKey === "string")
    .map((key): AccessPerson => ({
      ref: key.id,
      name: `${key.prefix}…`,
      platform: null,
      publicKey: key.publicKey ?? null,
      kind: "key",
      self: false,
      approved: key.approved !== false,
      lastSeenAt: key.lastUsedAt ?? null,
    }));
  return [...own, ...scripts];
}

/** By key, which a machine that does not name it still files the row under: by ref, another key of the same device would be let in for it. */
function rowFor(answer: DevicesAnswer, person: AccessPerson): DeviceView | null {
  const kth = person.publicKey === null ? null : keyThumbprint(person.publicKey);
  return answer.devices.find((row) => row.kind === "device" && (row.publicKey === undefined ? row.id === kth : row.publicKey === person.publicKey)) ?? null;
}

function listed(visibility: MachineVisibility, ref: string): boolean {
  return visibility.mode === "all" || visibility.devices.includes(ref);
}

/** Shown the machine and let in by it: either half missing and it cannot be reached. */
export function letIn(answer: DevicesAnswer, visibility: MachineVisibility, person: AccessPerson): boolean {
  if (person.self) return true;
  if (answer.localOnly === true || person.publicKey === null || !listed(visibility, person.ref)) return false;
  const row = rowFor(answer, person);
  if (!answer.lock || row?.state === "known") return true;
  // Under the machine's own lock an approved one gets in on that word, though it has not come by yet; under one turned on by hand it asks (Q1.668).
  return visibility.mode === "all" && person.approved && row === null && answer.lockedByHand === false;
}

/** `local` is whether the machine runs on this computer; from anywhere else a list of one is still a list. Null is a list with no lock behind it, which keeps nobody out. */
export function accessMode(
  answer: DevicesAnswer,
  visibility: MachineVisibility,
  people: readonly AccessPerson[],
  local: boolean,
): AccessMode | null {
  // The lock holds out whoever nobody has said is the owner's, and nobody else; closed to the relay, a choice half made.
  if (visibility.mode === "all" && answer.localOnly !== true) return "all";
  if (!answer.lock) return null;
  // Said only where every half says it, or a choice half made would read as made and could not be pressed again.
  if (!local || visibility.mode !== "listed" || othersIn(answer, visibility, people)) return "listed";
  // Agents of the owner's other machines come in through the relay, so with them on it stays open to nobody but them.
  return answer.localOnly !== false || visibility.agents ? "here" : "listed";
}

/** Whether either half holds anybody but the device drawing this: a person of the account's, or a device it cannot place. */
function othersIn(answer: DevicesAnswer, visibility: MachineVisibility, people: readonly AccessPerson[]): boolean {
  return (
    people.some((person) => !person.self && (listed(visibility, person.ref) || rowFor(answer, person)?.state === "known")) ||
    otherRows(answer, people).some((row) => row.kind === "device" && row.state === "known")
  );
}

/** Rows no device or key of this account accounts for: a linked machine, a grantee's device, a key since replaced. */
export function otherRows(answer: DevicesAnswer, people: readonly AccessPerson[]): DeviceView[] {
  const drawn = new Set(people.map((person) => rowFor(answer, person)?.id));
  return answer.devices.filter((row) => !drawn.has(row.id) && row.id !== answer.you);
}

export type AccessChange =
  | { what: "mode"; mode: AccessMode }
  | { what: "person"; ref: string; on: false }
  /** With the key whose code was compared: the server may name another by the time of the press (Q1.668). */
  | { what: "person"; ref: string; on: true; publicKey: string }
  /** Under "all": whether a device nobody has said is the owner's waits. */
  | { what: "ask"; on: boolean }
  | { what: "agents"; on: boolean };

export interface AccessPlan {
  /** Null leaves the lock as it stands. */
  lock: boolean | null;
  /** Whether the machine stops taking connections from the relay at all; null leaves it, as on a daemon with no such thing (Q1.666). */
  localOnly: boolean | null;
  remove: string[];
  approve: string[];
  add: { publicKey: string; name: string; platform: string; ref: string | null; kind: DeviceView["kind"] }[];
  patch: { mode?: MachineVisibility["mode"]; devices?: string[]; agents?: boolean | null };
}

/** It holds another key than the one whose code was on the screen, so nothing was compared and nothing is written. */
export class KeyMovedError extends Error {
  constructor() {
    super("It has a new code. Compare it again.");
    this.name = "KeyMovedError";
  }
}

/** What a press was worked out from and what it left: the machine's list, the account's devices, and what the server says of both. */
export interface AccessState {
  answer: DevicesAnswer;
  people: AccessPerson[];
  visibility: MachineVisibility;
}

/** A person as a row the machine has not seen yet; none for one holding no key. */
function joiningRow(person: AccessPerson): AccessPlan["add"] {
  return person.publicKey === null
    ? []
    : [{ publicKey: person.publicKey, name: person.name, platform: person.platform ?? "", ref: person.ref, kind: "device" }];
}

/** Everything one press changes, on the machine and at the server, worked out before either is told. */
export function accessPlan(input: {
  answer: DevicesAnswer;
  visibility: MachineVisibility;
  people: readonly AccessPerson[];
  machines: readonly OtherMachine[];
  /** This device's own list, which "all" lets in and nobody else: the server's word alone opens nothing. Null before there is one. */
  trust: TrustList | null;
  /** The machine runs on this computer: pressed anywhere else, closing it would shut out whoever pressed. */
  local: boolean;
  change: AccessChange;
}): AccessPlan {
  const { answer, visibility, people, machines, trust, local, change } = input;
  const joining = change.what === "person" && change.on ? (people.find((person) => person.ref === change.ref && person.publicKey === change.publicKey) ?? null) : null;
  if (change.what === "person" && change.on && joining === null) throw new KeyMovedError();
  const trusted = (person: AccessPerson): boolean => (trust === null ? person.approved : person.publicKey !== null && trust.keys[person.ref]?.key === person.publicKey);
  const reach = (closed: boolean): boolean | null =>
    answer.localOnly === undefined || answer.localOnly === (closed && local) ? null : closed && local;
  const linked = answer.devices.filter((row) => row.kind === "machine");
  const introduce = (): Pick<AccessPlan, "approve" | "add"> => {
    const row = (one: OtherMachine): DeviceView | undefined =>
      linked.find((held) => (held.publicKey === undefined ? held.ref === one.id : held.publicKey === one.publicKey));
    return {
      approve: machines.flatMap((one) => (row(one)?.state === "pending" ? [row(one)?.id ?? ""] : [])),
      add: machines.flatMap((one) =>
        row(one) === undefined ? [{ publicKey: one.publicKey, name: one.name, platform: "", ref: one.id, kind: "machine" as const }] : [],
      ),
    };
  };

  if (change.what === "agents") {
    const held = change.on && answer.lock ? introduce() : { approve: [], add: [] };
    const alone = answer.lock && visibility.mode === "listed" && !othersIn(answer, visibility, people);
    return {
      lock: null,
      localOnly: reach(alone && !change.on),
      remove: change.on || !answer.lock ? [] : linked.map((row) => row.id),
      ...held,
      patch: { agents: change.on },
    };
  }
  const all = change.what === "mode" && change.mode === "all";
  if (change.what === "ask" && !change.on) return { lock: false, localOnly: null, remove: [], approve: [], add: [], patch: {} };
  if (all || change.what === "ask") {
    // Under the lock whoever this device already takes as the owner's is let in at once; anybody else waits (Q1.668).
    const lock = all ? answer.lock : true;
    const own = lock ? people.filter((person) => !person.self && trusted(person) && rowFor(answer, person)?.state !== "known") : [];
    const machinesIn = lock && visibility.agents ? introduce() : { approve: [], add: [] };
    return {
      // Already on, it is left as it is: a press that did not name it must not turn the machine's own lock into a person's.
      lock: !all && !answer.lock ? true : null,
      localOnly: reach(false),
      remove: [],
      approve: [...own.flatMap((person) => rowFor(answer, person)?.id ?? []), ...machinesIn.approve],
      add: [...own.flatMap((person) => (rowFor(answer, person) === null ? joiningRow(person) : [])), ...machinesIn.add],
      patch: all ? { mode: "all" } : {},
    };
  }
  if (joining !== null && visibility.mode === "all" && answer.lock && answer.localOnly !== true) {
    // Shown the machine already, it only has to be let in: nobody else moves, and no list begins.
    const row = rowFor(answer, joining);
    return {
      lock: null,
      localOnly: null,
      remove: [],
      approve: row?.state === "pending" ? [row.id] : [],
      add: row !== null ? [] : joiningRow(joining),
      patch: {},
    };
  }

  // From everybody, those that have reached the machine; from a list, the list, and only what the press names moves.
  const on = new Set([
    ...people.filter((person) => person.self).map((person) => person.ref),
    ...(visibility.mode === "listed"
      ? visibility.devices
      : people.filter((person) => rowFor(answer, person)?.state === "known").map((person) => person.ref)),
  ]);
  const only = change.what === "mode" && change.mode === "here";
  if (only) for (const ref of [...on]) if (!people.some((person) => person.self && person.ref === ref)) on.delete(ref);
  if (joining !== null) on.add(joining.ref);
  if (change.what === "person" && !change.on && !people.some((one) => one.self && one.ref === change.ref)) on.delete(change.ref);

  // Silence closes it with the machine (null); a choice of devices keeps what the machines had, which silence would take away.
  const agents = only ? null : visibility.mode === "all" ? visibility.agents : undefined;
  const reached = agents === undefined ? visibility.agents : agents === true;
  const waiting = joining === null ? null : rowFor(answer, joining);
  const machinesIn = reached && !answer.lock ? introduce() : { approve: [], add: [] };
  const kept = new Set(people.filter((person) => on.has(person.ref)).map((person) => rowFor(answer, person)?.id));
  const others = new Set(otherRows(answer, people).map((row) => row.id));
  // One left off that never came by has no row to put out, and may have been approved for this machine: its key is refused here from now on.
  const absent = people.flatMap((person) => (on.has(person.ref) || person.publicKey === null || rowFor(answer, person) !== null ? [] : (keyThumbprint(person.publicKey) ?? [])));
  const strangers = !only && answer.devices.some((row) => row.kind === "device" && row.state === "known" && others.has(row.id));
  return {
    lock: true,
    localOnly: reach(!reached && !strangers && !people.some((person) => !person.self && on.has(person.ref))),
    remove: [
      ...answer.devices
        .filter((row) => row.state === "known" && row.id !== answer.you && !kept.has(row.id))
        .filter((row) => (row.kind === "machine" ? !reached : only || !others.has(row.id)))
        .map((row) => row.id),
      ...(change.what === "mode" ? absent : []),
    ],
    approve: [...(waiting === null ? [] : [waiting.id]), ...machinesIn.approve],
    add: [
      ...(joining === null || waiting !== null ? [] : joiningRow(joining)),
      ...machinesIn.add,
    ],
    patch: { mode: "listed", devices: [...on], ...(agents === undefined ? {} : { agents }) },
  };
}

export interface AccessDoors {
  setDeviceLock(on: boolean, device: { publicKey: string; name: string; platform: string } | null, localOnly?: boolean): Promise<DevicesAnswer>;
  removeDevice(id: string): Promise<DevicesAnswer>;
  approveDevice(id: string): Promise<DevicesAnswer>;
  addDevice(device: AccessPlan["add"][number]): Promise<DevicesAnswer>;
  devices(): Promise<DevicesAnswer>;
}

/** The machine first, and what opens it last: cut short anywhere, a press leaves a machine shut to more than it says, never open to more. */
export async function applyAccess(
  plan: AccessPlan,
  daemon: AccessDoors,
  self: { publicKey: string; name: string; platform: string } | null,
  save: (patch: AccessPlan["patch"]) => Promise<void>,
): Promise<DevicesAnswer> {
  const closing = plan.localOnly === true;
  let answer = plan.lock === true || closing ? await daemon.setDeviceLock(true, self, closing ? true : undefined) : null;
  for (const id of plan.remove) answer = await daemon.removeDevice(id);
  for (const id of plan.approve) answer = await daemon.approveDevice(id);
  for (const one of plan.add) {
    try {
      answer = await daemon.addDevice(one);
    } catch (error) {
      // A daemon from before the route: shown the machine, the device asks by itself, and waits there to be let in.
      if (!meansRouteAbsent(error)) throw error;
    }
  }
  // Nothing named is a press on the machine alone: the server answers an empty write with a refusal.
  if (Object.keys(plan.patch).length > 0) await save(plan.patch);
  if (plan.lock === false) answer = await daemon.setDeviceLock(false, null);
  else if (plan.localOnly === false) answer = await daemon.setDeviceLock(true, null, false);
  return answer ?? (await daemon.devices());
}

/** Where a hidden machine is opened from: a computer that shows it, itself first of all, or another device let in to it. */
export function hiddenWayIn(count: number): string {
  return `To show ${count === 1 ? "it" : "them"} here, open Settings → Machines on a device that has ${count === 1 ? "it" : "them"}.`;
}

/** Instead of "No machines yet." where there is one, and this device is not shown it. */
export function hiddenText(hidden: readonly { name: string }[]): string {
  const [first] = hidden;
  return hidden.length === 1 && first !== undefined
    ? `${first.name} is hidden from this device.`
    : `${String(hidden.length)} machines are hidden from this device.`;
}

/** A chat or a task open on this device when its machine was hidden from it: named, and null for a machine that is simply gone. */
export function hiddenMachineText(hidden: readonly { id: string; name: string }[], machine: string): string | null {
  const held = hidden.find((one) => one.id === machine);
  return held === undefined ? null : hiddenText([held]);
}
