import { approvalCode, keyFingerprint, keyThumbprint, makeVouch, VOUCH_RENEW_MS, type StaticKey, type VouchKind, type VouchWord } from "@reemoat/protocol";
import { shownName } from "./deviceAccess";
import { fromBase64Url } from "./e2ee";
import { saveTrust, trustOf, type Trusted, type TrustList } from "./trust";
import type { DeviceRecord, MachineVisibility } from "./wire";

// Which keys this device says are its owner's, and what it says of them to each machine (Q1.668). The list is this device's own:
// a server that could add to it could let itself in anywhere.

/** Somebody waiting to be said for, as `GET /v1/me/approvals` names them. */
export interface Asking {
  ref: string;
  kind: "device" | "key" | "machine";
  name: string;
  platform: string | null;
  publicKey: string;
  since: number;
}

/**
 * Once, on a device older than this list: whoever could already open everything keeps doing so without a question each. The server's
 * word is taken for it that one time, as it is for a machine's key at first contact (Q1.657), and never at a machine locked by hand.
 */
export function seedTrust(
  devices: readonly DeviceRecord[],
  keys: readonly { id: string; revokedAt: number | null; publicKey?: string | null; approved?: boolean }[],
  machines: readonly { id: string; key: string }[],
): TrustList {
  const list: TrustList = { keys: {}, later: {} };
  for (const one of [...devices.filter((device) => !device.current), ...keys]) {
    if (one.revokedAt === null && typeof one.publicKey === "string" && one.approved !== false) {
      list.keys[one.id] = { key: one.publicKey, kind: "device", seeded: true };
    }
  }
  for (const one of machines) list.keys[one.id] = { key: one.key, kind: "machine", seeded: true };
  return list;
}

/** A machine as far as a word about somebody else goes: what it is reached by, and whom it is shown to. */
export interface VouchTarget {
  id: string;
  /** The key this device holds for it, never one the server has just named. */
  key: string | null;
  owned: boolean;
  enrolled: boolean;
  visibility: MachineVisibility | undefined;
  /** Its agents may message, and be messaged by, those on the owner's other machines. */
  linked: boolean;
  /** Its owner turned the lock on; null until the machine has said, or from one that cannot say. */
  lockedByHand: boolean | null;
}

export interface WantedVouch {
  ref: string;
  publicKey: string;
  kind: VouchKind;
  /** "told" where no code was compared, which the machine holds against it once its owner turns the lock on. */
  word: VouchWord;
  machine: string;
  machineKey: string;
}

/** Everything this device would say: each key it trusts, to each machine that key is shown. */
export function wantedVouches(list: TrustList, machines: readonly VouchTarget[]): WantedVouch[] {
  const out: WantedVouch[] = [];
  for (const [ref, { key, kind, seeded }] of Object.entries(list.keys)) {
    const source = kind === "machine" ? machines.find((one) => one.id === ref) : undefined;
    // Gone from the account, changed its key, or kept to itself: nothing is said for it.
    if (kind === "machine" && (source === undefined || !source.owned || !source.linked || source.key !== key)) continue;
    for (const machine of machines) {
      if (machine.key === null || !machine.enrolled || machine.id === ref) continue;
      if (seeded === true && machine.lockedByHand !== false) continue;
      const shown =
        kind === "machine"
          ? machine.owned && machine.linked && machine.visibility?.agents !== false
          : machine.visibility === undefined || machine.visibility.mode === "all" || machine.visibility.devices.includes(ref);
      if (shown) out.push({ ref, publicKey: key, kind, word: seeded === true ? "told" : "compared", machine: machine.id, machineKey: machine.key });
    }
  }
  return out;
}

export interface MadeVouch {
  ref: string;
  publicKey: string;
  machine: string;
  machineKey: string;
  at: number;
}

/** What is missing from the server or going stale there, by the key it is about. */
export function owedVouches(wanted: readonly WantedVouch[], made: readonly MadeVouch[], now = Date.now()): Map<string, WantedVouch[]> {
  const held = new Map(made.map((one) => [`${one.ref} ${one.machine}`, one]));
  const owed = new Map<string, WantedVouch[]>();
  for (const one of wanted) {
    const was = held.get(`${one.ref} ${one.machine}`);
    if (was !== undefined && was.publicKey === one.publicKey && was.machineKey === one.machineKey && now - was.at < VOUCH_RENEW_MS) continue;
    owed.set(one.ref, [...(owed.get(one.ref) ?? []), one]);
  }
  return owed;
}

function bytesOf(key: string): Uint8Array {
  const bytes = fromBase64Url(key);
  if (bytes === null || bytes.length !== 32) throw new Error("a key this build cannot read");
  return bytes;
}

export interface SentVouch {
  machine: string;
  machineKey: string;
  at: number;
  mac: string;
}

/** One key exchange a machine, however many keys are spoken for: each crosses into the shell. */
export function vouchWriter(self: StaticKey): (wanted: readonly WantedVouch[], at?: number) => Promise<SentVouch[]> {
  const shared = new Map<string, Promise<Uint8Array>>();
  const once: StaticKey = {
    publicKey: self.publicKey,
    dh(peer) {
      const name = String(peer);
      const held = shared.get(name) ?? self.dh(peer);
      shared.set(name, held);
      return held;
    },
  };
  return (wanted, at = Date.now()) =>
    Promise.all(
      wanted.map(async (one) => {
        const { mac } = await makeVouch(once, bytesOf(one.machineKey), bytesOf(one.publicKey), one.kind, at, one.word);
        return { machine: one.machine, machineKey: one.machineKey, at, mac };
      }),
    );
}

/** Who is asked about here, machines last: nobody already trusted by that key, and no machine put off by the key it still has. */
export function stillAsking(asking: readonly Asking[], list: TrustList | null): Asking[] {
  return asking
    .filter((one) => keyThumbprint(one.publicKey) !== null && list?.keys[one.ref]?.key !== one.publicKey && !(one.kind === "machine" && list?.later[one.ref] === one.publicKey))
    .map((one) => ({ ...one, name: shownName(one.name, one.kind === "machine" ? "Unnamed machine" : "Unnamed device"), platform: one.platform === null ? null : shownName(one.platform, "") }))
    .sort((a, b) => Number(a.kind === "machine") - Number(b.kind === "machine"));
}

/** What the other screen shows: a machine prints its key's fingerprint, everything else its approval code. Null for a key this build cannot read. */
export function askingCode(ask: Pick<Asking, "kind" | "publicKey">): string | null {
  const bytes = fromBase64Url(ask.publicKey);
  if (bytes === null || bytes.length !== 32) return null;
  return ask.kind === "machine" ? keyFingerprint(bytes) : approvalCode(bytes);
}

/** What the card says after its name; a script goes by its key's own prefix. */
export function askingWhat(kind: Asking["kind"]): string {
  switch (kind) {
    case "device":
      return "wants to open your machines";
    case "key":
      return "is an API key that wants to open your machines";
    case "machine":
      return "wants its agents to message the ones on your other machines";
    default: {
      const unreached: never = kind;
      return unreached;
    }
  }
}

/** A failed pass is not asked again on every listing: each write spends the budget minting shares. */
const RETRY_AFTER_MS = 60_000;
/** What was said is compared with the server's copy this often though nothing moved, which is what renews it. */
const RECHECK_AFTER_MS = 24 * 60 * 60 * 1000;

export interface DeskDeps {
  /** This device as the server names it, and the key it answers for; null in a browser, which holds none. */
  device: () => string | null;
  self: () => StaticKey | null;
  read: () => Promise<{ waiting: Asking[]; made: MadeVouch[] }>;
  send: (ref: string, publicKey: string, vouches: readonly SentVouch[]) => Promise<unknown>;
  /** Asked once, on a device older than the list. */
  seed: () => Promise<TrustList>;
  targets: () => VouchTarget[];
  /** The machine on this computer, by the key read off it with no server between; null where there is none of its own. */
  here: () => { id: string; key: string } | null;
  asking: (asking: Asking[]) => void;
  /** Machines were spoken for: their links are minted again, since a link carries the word. */
  linksOwed: () => void;
  /** The server no longer knows this ref by this key, so nothing more is said for it. */
  gone: (error: unknown) => boolean;
  now: () => number;
}

/** Runs behind the listing: draws who waits, and keeps what this device says of the keys it trusts current. */
export class ApprovalDesk {
  private running: Promise<void> | null = null;
  private settled = "";
  private nextAt = 0;
  private held: Asking[] = [];

  constructor(private readonly deps: DeskDeps) {}

  /** What a listing said. One pass at a time; a listing during one adds nothing the next will not say. */
  landed(approval: { approved: boolean | null; waiting: number } | null): Promise<void> {
    if (approval?.approved !== true) {
      this.show([]);
      return Promise.resolve();
    }
    this.running ??= this.pass(approval.waiting)
      .catch(() => {
        this.nextAt = this.deps.now() + RETRY_AFTER_MS;
        this.settled = "";
      })
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  private async pass(waiting: number): Promise<void> {
    const device = this.deps.device();
    const self = this.deps.self();
    if (device === null || self === null) return this.show([]);
    const list = await this.listFor(device);
    const wanted = wantedVouches(list, this.deps.targets());
    const now = this.deps.now();
    const sign = JSON.stringify(wanted);
    const due = this.settled === "" ? now >= this.nextAt : sign !== this.settled || now >= this.nextAt;
    if (waiting === 0) this.show([]);
    if (waiting === 0 && !due) return;

    const answer = await this.deps.read();
    // Read again: a press while that was out is newer than this pass.
    this.show(stillAsking(answer.waiting, trustOf(device)));
    if (!due) return;
    const write = vouchWriter(self);
    let spoke = false;
    for (const [ref, owed] of owedVouches(wanted, answer.made, now)) {
      try {
        await this.deps.send(ref, owed[0]!.publicKey, await write(owed, now));
        spoke ||= owed[0]!.kind === "machine";
      } catch (error) {
        if (!this.deps.gone(error)) throw error;
        this.edit(device, (current) => {
          if (current.keys[ref]?.key === owed[0]!.publicKey) delete current.keys[ref];
        });
      }
    }
    this.settled = sign;
    this.nextAt = now + RECHECK_AFTER_MS;
    if (spoke) this.deps.linksOwed();
  }

  private async listFor(device: string): Promise<TrustList> {
    if (trustOf(device) === null) saveTrust(device, await this.deps.seed());
    const here = this.deps.here();
    const held = here === null ? undefined : trustOf(device)?.keys[here.id];
    if (here !== null && (held?.key !== here.key || held.seeded === true)) {
      this.edit(device, (list) => {
        list.keys[here.id] = { key: here.key, kind: "machine" };
      });
    }
    return trustOf(device) ?? { keys: {}, later: {} };
  }

  private edit(device: string, change: (list: TrustList) => void): void {
    const list = trustOf(device) ?? { keys: {}, later: {} };
    change(list);
    saveTrust(device, list);
  }

  private show(asking: Asking[]): void {
    if (JSON.stringify(asking) === JSON.stringify(this.held)) return;
    this.held = asking;
    this.deps.asking(asking);
  }

  /** Somebody compared the code: said for every machine that may be shown to it, in one write. */
  async letIn(ask: Pick<Asking, "ref" | "kind" | "publicKey">): Promise<void> {
    const device = this.deps.device();
    const self = this.deps.self();
    if (device === null || self === null) throw new Error("Only a device with a key of its own can let another in.");
    const trusted: Trusted = { key: ask.publicKey, kind: ask.kind === "machine" ? "machine" : "device" };
    await this.listFor(device);
    const wanted = wantedVouches({ keys: { [ask.ref]: trusted }, later: {} }, this.deps.targets());
    await this.deps.send(ask.ref, ask.publicKey, await vouchWriter(self)(wanted, this.deps.now()));
    this.edit(device, (list) => {
      list.keys[ask.ref] = trusted;
      delete list.later[ask.ref];
    });
    this.show(this.held.filter((one) => one.ref !== ask.ref));
    if (ask.kind === "machine") this.deps.linksOwed();
  }

  /** A machine only: its agents go on without the others, and it is not asked about here again by this key. */
  later(ask: Asking): void {
    const device = this.deps.device();
    if (device !== null) {
      this.edit(device, (list) => {
        list.later[ask.ref] = ask.publicKey;
      });
    }
    this.show(this.held.filter((one) => one.ref !== ask.ref));
  }

  /** Turned away at the server: whoever it was is not drawn until the next listing says otherwise. */
  gone(ref: string): void {
    const device = this.deps.device();
    if (device !== null) this.edit(device, (list) => void delete list.keys[ref]);
    this.show(this.held.filter((one) => one.ref !== ref));
  }
}
