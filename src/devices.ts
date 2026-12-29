import {
  approvalCode,
  drawable,
  keyFingerprint,
  readVouch,
  readVouches,
  VOUCH_SKEW_MS,
  VOUCH_TTL_MS,
  type DeviceDescription,
  type StaticKey,
} from "@reemoat/protocol";
import type { Principal } from "./auth.js";
import { jwkThumbprint, x25519Jwk } from "./token.js";

// Which keys have opened an encrypted channel to this machine: a journal while the lock is off, the allowlist while it is on (Q1.655).
// Loopback is outside it: a request with no channel has no key, and is this computer's own.

export type KnownDeviceKind = "device" | "machine";

export type KnownDeviceState = "known" | "pending";

export interface KnownDevice {
  /** RFC 7638 thumbprint of the initiator's static key, as a capability's cnf.jkt spells it. */
  kth: string;
  publicKey: string;
  kind: KnownDeviceKind;
  /** What the caller calls itself, or the Authority's label for a linked machine. Drawn, never decided on. */
  label: string | null;
  platform: string | null;
  subject: string;
  /** The Authority's id for it: a device id, or the linked machine's. */
  ref: string | null;
  state: KnownDeviceState;
  firstSeenAt: number;
  lastSeenAt: number;
}

export interface KnownDeviceStore {
  get(kth: string): KnownDevice | null;
  list(): KnownDevice[];
  save(device: KnownDevice): void;
  remove(kth: string): boolean;
  locked(): boolean;
  setLocked(on: boolean): void;
  /** Whether anybody has said, either way, whether the lock is on. */
  lockChosen(): boolean;
  /** Turned on by the machine itself, with nobody asked. */
  lockDefaulted(): boolean;
  setLockDefaulted(on: boolean): void;
  /** Locked with nobody to let anybody in: the first device to arrive is taken at its word (Q1.668). */
  firstOpen(): boolean;
  setFirstOpen(on: boolean): void;
  /** Keys somebody here put out. An approval made elsewhere, before or since, does not bring one back. */
  putOut(kth: string): boolean;
  setPutOut(kth: string, on: boolean, now?: number): void;
  /** Kept to this computer: no channel is taken from outside at all (Q1.666). */
  localOnly(): boolean;
  setLocalOnly(on: boolean): void;
  /** Rows not let in and last seen after the given time. A store without it is counted by its list. */
  countPending?(seenAfter: number): number;
}

export interface DeviceView {
  id: string;
  /** The key itself, so an app can tell this row from an account's device by more than a name. */
  publicKey: string;
  kind: KnownDeviceKind;
  label: string | null;
  platform: string | null;
  subject: string;
  ref: string | null;
  state: KnownDeviceState;
  firstSeenAt: number;
  lastSeenAt: number;
  /** Compared by eye with what the waiting device shows; null for a stored key this build cannot read. */
  code: string | null;
}

export interface DevicesAnswer {
  lock: boolean;
  /** Somebody turned the lock on, so a server's list of old devices opens nothing here (Q1.668). */
  lockedByHand: boolean;
  /** Under the lock alone: the machine takes no connection from the relay, so nobody on the list but this computer gets in. */
  localOnly: boolean;
  fingerprint: string | null;
  /** The asking capability's own key, so a list can say which row is this device. */
  you: string | null;
  devices: DeviceView[];
}

export const MAX_DEVICE_LABEL_CHARS = 128;
export const MAX_DEVICE_PLATFORM_CHARS = 32;

/** Journal rows kept while the lock is off; the least recently seen goes first. A locked list is never trimmed. */
export const MAX_KNOWN_DEVICES = 256;

/** Requests waiting at once. Past it the oldest goes, and a device still asking comes back on its next dial. */
export const MAX_PENDING_DEVICES = 16;

export const PENDING_DEVICE_TTL_MS = 24 * 60 * 60 * 1000;

/** A key put out is not filed as asking again while a capability it was given may still live, five minutes and a minute's leeway (Q1.665). */
const PUT_OUT_QUIET_MS = 6 * 60 * 1000;

const THUMBPRINT = /^[A-Za-z0-9_-]{43}$/;

/** A row's last_seen moves at most this often: a pool opens a connection per request. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export function readDeviceDescription(value: unknown): DeviceDescription | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const name = drawable(record["name"], MAX_DEVICE_LABEL_CHARS);
  if (name === null) return null;
  return { name, platform: drawable(record["platform"], MAX_DEVICE_PLATFORM_CHARS) ?? "" };
}

export function decodeDeviceKey(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(text)) return null;
  const bytes = new Uint8Array(Buffer.from(text, "base64url"));
  return bytes.length === 32 ? bytes : null;
}

export class DeviceGate {
  private readonly watchers = new Map<string, Set<() => void>>();
  /** Keys put out while the lock is on: the app behind one redials at once, and would stand here waiting to be let back in. */
  private readonly putOut = new Map<string, number>();
  private readonly reachWatchers = new Set<() => void>();

  constructor(
    private readonly store: KnownDeviceStore,
    /** Read at every use: a 409 on the dial can promote another key (machineKeyRotation). */
    private readonly machineKey: () => string | null,
  ) {}

  get locked(): boolean {
    return this.store.locked();
  }

  get lockedByHand(): boolean {
    return this.store.locked() && !this.store.lockDefaulted();
  }

  /** The lock on where nobody has said, with every key already known let in; one used before it kept a list knows nobody, and waits a start (Q1.668). */
  lockByDefault(usedBefore: boolean): boolean {
    const known = this.store.list().some((device) => device.kind === "device" && device.state === "known");
    if (this.store.lockChosen() || (usedBefore && !known)) return false;
    // Marked first: cut short between the two, a machine nobody chose for is still one nobody chose for.
    this.store.setLockDefaulted(true);
    this.store.setLocked(true);
    this.store.setFirstOpen(!known);
    return true;
  }

  /** The other default, said at enrollment for a machine nobody could let a device in on. A choice already made stands. */
  leaveOpen(): void {
    if (!this.store.lockChosen()) this.store.setLocked(false);
  }

  /** Never without the lock: opened by either, and an earlier build that turns the lock off knows nothing of this one. */
  get localOnly(): boolean {
    return this.store.locked() && this.store.localOnly();
  }

  /** Called after every write that may have moved `localOnly`; the listener reads it, since a write may have changed nothing. */
  onReachChanged(listener: () => void): () => void {
    this.reachWatchers.add(listener);
    return () => this.reachWatchers.delete(listener);
  }

  /**
   * Run before `admit`, which cannot wait: lets a key in on the word of a device this machine already knows (Q1.668). The device
   * must be the same account's, so nobody gains more here than their own capability carries, and never another machine.
   */
  async takeVouches(
    peer: { kth: string; publicKey: Uint8Array },
    principal: Principal,
    described: DeviceDescription | null,
    offered: unknown,
    machine: StaticKey,
    now = Date.now(),
  ): Promise<void> {
    const vouches = readVouches(offered);
    if (vouches.length === 0) return;
    const kind: KnownDeviceKind = principal.link === null ? "device" : "machine";
    const wanted = (): boolean => this.store.locked() && this.store.get(peer.kth)?.state !== "known" && !this.store.putOut(peer.kth);
    try {
      if (!wanted()) return;
      for (const vouch of vouches) {
        if (vouch.at > now + VOUCH_SKEW_MS || vouch.at < now - VOUCH_TTL_MS || !this.mayVouch(vouch.by, principal)) continue;
        const word = await readVouch(machine, peer.publicKey, kind, vouch);
        if (word === null || (word === "told" && this.lockedByHand)) continue;
        // Asked again after the wait: the approving device, or this one, may have been put out meanwhile.
        if (!wanted() || !this.mayVouch(vouch.by, principal)) return;
        this.store.save({ ...this.rowFor(peer, principal, described, now), state: "known" });
        return;
      }
    } catch {
      // A list that cannot be read or written lets nobody in; the device asks again at its next dial.
    }
  }

  private mayVouch(by: string, principal: Principal): boolean {
    const bytes = decodeDeviceKey(by);
    const held = bytes === null ? null : this.store.get(jwkThumbprint(x25519Jwk(bytes)));
    return held !== null && held.state === "known" && held.kind === "device" && held.subject === principal.subject;
  }

  /** The row a channel's peer has or would have, before anything is decided about it. */
  private rowFor(
    peer: { kth: string; publicKey: Uint8Array },
    principal: Principal,
    described: DeviceDescription | null,
    now: number,
    held = this.store.get(peer.kth),
  ): KnownDevice {
    const kind: KnownDeviceKind = principal.link === null ? "device" : "machine";
    const label = kind === "machine" ? drawable(principal.link?.sourceLabel, MAX_DEVICE_LABEL_CHARS) : (described?.name ?? null);
    const platform = kind === "machine" ? null : described?.platform || null;
    const ref = kind === "machine" ? (principal.link?.sourceMachineId ?? null) : principal.deviceId;
    return {
      kth: peer.kth,
      publicKey: Buffer.from(peer.publicKey).toString("base64url"),
      kind,
      // A build that sends no description must not blank what an earlier one said.
      label: label ?? held?.label ?? null,
      platform: platform ?? held?.platform ?? null,
      subject: principal.subject,
      ref: ref ?? held?.ref ?? null,
      state: "known",
      firstSeenAt: held?.firstSeenAt ?? now,
      lastSeenAt: now,
    };
  }

  /** Called once per channel, after the capability verified against the handshake's key. False refuses the channel. */
  admit(
    peer: { kth: string; publicKey: Uint8Array },
    principal: Principal,
    described: DeviceDescription | null,
    now = Date.now(),
  ): boolean {
    let held: KnownDevice | null;
    let locked: boolean;
    let first: boolean;
    try {
      held = this.store.get(peer.kth);
      locked = this.store.locked();
      // A script holds the same scope and has nobody at it to let the owner's app in afterwards.
      const person = principal.link === null && principal.deviceId?.startsWith("dv_") === true && principal.scopes.includes("machine:admin");
      first = locked && person && this.store.firstOpen();
    } catch {
      // Whether this key is let in cannot be read, so it is not: the app dials again, and an open door is the worse mistake.
      return false;
    }
    const next = this.rowFor(peer, principal, described, now, held);

    // A machine let in to message the agents is not let in as a device, whatever a capability for its key now says.
    if (locked && held?.state === "known" && held.kind === "machine" && next.kind === "device") return false;
    if (held?.state === "known") {
      if (changed(held, next) || now - held.lastSeenAt >= TOUCH_INTERVAL_MS) this.record(() => this.store.save(next));
      return true;
    }
    if (!locked) {
      this.record(() => {
        this.store.save(next);
        this.store.setPutOut(peer.kth, false);
        this.trim("known", MAX_KNOWN_DEVICES);
      });
      return true;
    }
    if (first) {
      // Written before anybody is let in on it: a slot that would not close would take the next device at its word too.
      try {
        this.store.setFirstOpen(false);
        this.store.save(next);
        return true;
      } catch {
        return false;
      }
    }
    if (now - (this.putOut.get(peer.kth) ?? -Infinity) < PUT_OUT_QUIET_MS) return false;
    this.record(() => {
      this.store.save({ ...next, state: "pending" });
      this.expirePending(now);
      this.trim("pending", MAX_PENDING_DEVICES);
    });
    return false;
  }

  /** The decision is already made when this runs: a write that will not land costs a stale row, never a channel. */
  private record(write: () => void): void {
    try {
      write();
    } catch {
      // Nothing to report through: the next dial writes the row again.
    }
  }

  /** Ends a channel when its key is removed; the returned function forgets the watcher. */
  watch(kth: string, onRemoved: () => void): () => void {
    const set = this.watchers.get(kth) ?? new Set<() => void>();
    set.add(onRemoved);
    this.watchers.set(kth, set);
    return () => {
      set.delete(onRemoved);
      if (set.size === 0) this.watchers.delete(kth);
    };
  }

  list(now = Date.now()): DeviceView[] {
    this.expirePending(now);
    return this.store
      .list()
      .sort((a, b) => Number(b.state === "pending") - Number(a.state === "pending") || b.lastSeenAt - a.lastSeenAt)
      .map((device) => {
        const key = decodeDeviceKey(device.publicKey);
        return {
          id: device.kth,
          publicKey: device.publicKey,
          kind: device.kind,
          // Held to the rule again on the way out: whoever runs as the owner can write this table (Q1.655).
          label: drawable(device.label, MAX_DEVICE_LABEL_CHARS),
          platform: drawable(device.platform, MAX_DEVICE_PLATFORM_CHARS),
          subject: device.subject,
          ref: device.ref,
          state: device.state,
          firstSeenAt: device.firstSeenAt,
          lastSeenAt: device.lastSeenAt,
          code: key === null ? null : approvalCode(key),
        };
      });
  }

  /** What the machine itself prints, for comparing against what an app pinned. */
  fingerprint(): string | null {
    const machine = decodeDeviceKey(this.machineKey() ?? "");
    return machine === null ? null : keyFingerprint(machine);
  }

  /** Zero while unlocked: nothing waits on anybody then, and a row left over is let in at its next dial. */
  pendingCount(now = Date.now()): number {
    if (!this.store.locked()) return 0;
    const seenAfter = now - PENDING_DEVICE_TTL_MS;
    return (
      this.store.countPending?.(seenAfter) ??
      this.store.list().filter((device) => device.state === "pending" && device.lastSeenAt > seenAfter).length
    );
  }

  /** By id, or by the code as somebody reads it off the waiting screen. Null when nothing or more than one row answers. */
  find(wanted: string): KnownDevice | null {
    const exact = this.store.get(wanted);
    if (exact !== null) return exact;
    const spelled = wanted.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
    if (spelled.length === 0) return null;
    const hits = this.list()
      .filter((view) => view.code !== null && view.code.replace(/-/g, "") === spelled)
      .map((view) => this.store.get(view.id));
    const one = hits.length === 1 ? hits[0] : null;
    return one ?? null;
  }

  approve(kth: string): boolean {
    const held = this.store.get(kth);
    if (held === null) return false;
    this.takeBack(kth);
    if (held.state !== "known") this.store.save({ ...held, state: "known" });
    this.openToList();
    return true;
  }

  /** Somebody let in by hand: whatever put the key out before is over, and nobody after it is taken at their word. */
  private takeBack(kth: string): void {
    this.putOut.delete(kth);
    this.store.setPutOut(kth, false);
    this.store.setFirstOpen(false);
  }

  /** Lets a caller in beside the switch it is about to turn on, when no channel ever recorded its key. */
  vouch(publicKey: string, kth: string, principal: Principal, described: DeviceDescription | null, now = Date.now()): boolean {
    if (decodeDeviceKey(publicKey) === null) return false;
    const held = this.store.get(kth);
    this.takeBack(kth);
    this.store.save({
      kth,
      publicKey,
      kind: "device",
      label: described?.name ?? held?.label ?? null,
      platform: described?.platform || held?.platform || null,
      subject: principal.subject,
      ref: principal.deviceId ?? held?.ref ?? null,
      state: "known",
      firstSeenAt: held?.firstSeenAt ?? now,
      lastSeenAt: now,
    });
    return true;
  }

  /** Lets a key in before it ever dialled: whoever may approve a waiting one may name one that is not waiting yet (Q1.665). */
  add(
    key: { publicKey: string; kth: string; kind: KnownDeviceKind; ref: string | null; subject: string },
    described: DeviceDescription | null,
    now = Date.now(),
  ): void {
    const held = this.store.get(key.kth);
    this.takeBack(key.kth);
    this.store.save({
      kth: key.kth,
      publicKey: key.publicKey,
      kind: key.kind,
      label: described?.name ?? held?.label ?? null,
      platform: described?.platform || held?.platform || null,
      subject: held?.subject ?? key.subject,
      ref: key.ref ?? held?.ref ?? null,
      state: "known",
      firstSeenAt: held?.firstSeenAt ?? now,
      lastSeenAt: held?.lastSeenAt ?? now,
    });
    this.openToList();
  }

  /** Letting somebody in opens a machine kept to its own computer: known here, they would otherwise find no way to it. */
  private openToList(): void {
    if (!this.store.localOnly()) return;
    this.store.setLocalOnly(false);
    this.reachChanged();
  }

  private reachChanged(): void {
    for (const listener of [...this.reachWatchers]) listener();
  }

  remove(kth: string, now = Date.now()): boolean {
    const held = this.store.get(kth);
    // A key refused while it waits may still be approved later; one that was in, or that never came, stays out until let in here.
    if (held?.state !== "pending" && THUMBPRINT.test(kth)) this.store.setPutOut(kth, true, now);
    if (this.store.locked() && held?.state === "known") {
      for (const [key, at] of this.putOut) if (now - at >= PUT_OUT_QUIET_MS) this.putOut.delete(key);
      this.putOut.set(kth, now);
    }
    const removed = this.store.remove(kth);
    for (const end of [...(this.watchers.get(kth) ?? [])]) end();
    return removed;
  }

  /** `localOnly` left out stays as it stands; the lock off clears it, or the next lock would close the machine by surprise. */
  setLocked(on: boolean, localOnly?: boolean): void {
    // Cleared on the way in too: a build older than localOnly takes the lock off and leaves it standing.
    if (!on || localOnly === false || !this.store.locked()) this.store.setLocalOnly(false);
    // Closed only once the lock is on, since localOnly means nothing without it.
    this.store.setLocked(on);
    // Somebody chose: from here nobody is taken at their word (lockByDefault).
    this.store.setLockDefaulted(false);
    this.store.setFirstOpen(false);
    if (on && localOnly === true) this.store.setLocalOnly(true);
    this.reachChanged();
  }

  private expirePending(now: number): void {
    for (const device of this.store.list()) {
      if (device.state === "pending" && now - device.lastSeenAt >= PENDING_DEVICE_TTL_MS) this.store.remove(device.kth);
    }
  }

  private trim(state: KnownDeviceState, max: number): void {
    const rows = this.store
      .list()
      .filter((device) => device.state === state)
      .sort((a, b) => a.lastSeenAt - b.lastSeenAt);
    for (const device of rows.slice(0, Math.max(0, rows.length - max))) this.store.remove(device.kth);
  }
}

function changed(held: KnownDevice, next: KnownDevice): boolean {
  return (
    held.label !== next.label ||
    held.platform !== next.platform ||
    held.subject !== next.subject ||
    held.ref !== next.ref ||
    held.kind !== next.kind
  );
}
