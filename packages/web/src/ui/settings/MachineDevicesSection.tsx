import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  deviceName,
  deviceRows,
  KeyMovedError,
  letIn,
  otherRows,
  removable,
  type AccessChange,
  type AccessPerson,
} from "../../deviceAccess";
import { errorText, meansRouteAbsent } from "../../http";
import type { MachineId } from "../../ids";
import { daemonRead, type MachineState } from "../../machine";
import { deviceLabel, nativeBoot } from "../../native";
import { platformName } from "../../platform";
import { MACHINE_GONE } from "../../plugins";
import { store, type AppState } from "../../store";
import type { DeviceView, DevicesAnswer } from "../../wire";
import { Badge, Button, Empty, NotReachable, SkeletonRow, Spinner, SwitchRow, TwoStep, shortDuration } from "../bits";
import { EmptyRow, Group, TABLE, TD, TWO_STEP_ROW } from "../kit/List";
import { toast } from "../Toast";
import { registryUnread } from "../Unreachable";
import { CODE, approveOnly } from "./approveOnly";
import { VisibleTo, WHO_CAN_OPEN } from "./VisibleTo";

/** Which keys may open a channel to this machine. The list is the machine's own, read through the channel, never the server's. */
export function MachineDevicesSection({ state, machineId }: { state: AppState; machineId: MachineId }): ReactNode {
  const machine = state.machines.find((candidate) => candidate.id === machineId) ?? null;
  if (machine === null) return registryUnread(state) ?? <Empty>{MACHINE_GONE}</Empty>;

  const read = daemonRead(machine.reach);
  if (read === "asking") {
    return (
      <Empty>
        <span className="inline-flex items-center gap-2">
          <Spinner /> Checking whether {machine.name} is reachable…
        </span>
      </Empty>
    );
  }
  if (read === "unreachable") {
    return (
      <Empty failed>
        <NotReachable machine={machine} />
      </Empty>
    );
  }
  return (
    <DeviceAccess
      key={machineId}
      machine={machine}
      local={state.localMachineId === machineId}
      waiting={state.devicesWaiting.get(machineId) ?? 0}
    />
  );
}

function DeviceAccess({
  machine,
  local,
  waiting,
}: {
  machine: MachineState;
  local: boolean;
  /** As the machine's last listing said: a change is the cue to read the list again. */
  waiting: number;
}): ReactNode {
  const machineId = machine.id;
  const machineName = machine.name;
  /** The owner's, from a server that keeps it: with neither, the lock below is the whole of what can be chosen. */
  const visibility = machine.visibility;
  const managed = visibility !== undefined;
  const [answer, setAnswer] = useState<DevicesAnswer | null>(null);
  /** The server's half as it stood when `answer` was read: a newer one beside an older lock would draw a shut machine as open. */
  const [seen, setSeen] = useState(visibility);
  const latest = useRef(visibility);
  latest.current = visibility;
  const listKey = visibility === undefined ? "" : [visibility.mode, ...visibility.devices].join(" ");
  const [people, setPeople] = useState<readonly AccessPerson[] | null>(null);
  const [unread, setUnread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Kept with the press it is about until another is made: reading the list again does not make it done. */
  const [failed, setFailed] = useState<{ change: AccessChange; text: string } | null>(null);
  const [absent, setAbsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  /** The count this component last wrote to the store: coming back as `waiting`, it is no cue to read the list again. */
  const wrote = useRef<number | null>(null);
  const asking = useRef(0);
  const peopled = useRef(false);

  const take = (next: DevicesAnswer, beside = latest.current): void => {
    // One still out was asked before this answer, and would put the older state back.
    asking.current += 1;
    const count = deviceRows(next).waiting.length;
    wrote.current = count;
    setAnswer(next);
    setSeen(beside);
    setUnread(false);
    store.noteDevicesWaiting(machineId, count);
    store.noteLocalOnly(machineId, next);
  };

  const ask = (): void => {
    const daemon = store.daemonFor(machineId);
    if (daemon === undefined) return;
    const mine = (asking.current += 1);
    void daemon.devices().then(
      (next) => {
        if (asking.current === mine) take(next);
      },
      (cause: unknown) => {
        if (asking.current !== mine) return;
        // An envelope-free 404 means the daemon predates the list: settled, not a failure.
        if (meansRouteAbsent(cause)) setAbsent(true);
        else setUnread(true);
      },
    );
  };

  const askPeople = (): void => {
    void store.accessPeople().then(
      (next) => {
        peopled.current = true;
        setPeople(next);
      },
      // Asked again beside a list already drawn, it leaves that list standing: a press reads its own.
      () => {
        if (!peopled.current) setUnread(true);
      },
    );
  };

  const askAgain = (): void => {
    setUnread(false);
    ask();
    if (managed) askPeople();
  };

  // With the list, or a device that signed in since would wait here as a stranger and be let in to a machine it is not shown.
  useEffect(() => {
    if (managed) askPeople();
  }, [machineId, managed, waiting]);

  useEffect(() => {
    const own = wrote.current === waiting;
    wrote.current = null;
    if (!own) ask();
    return () => {
      asking.current += 1;
    };
  }, [machineId, waiting]);

  // Narrowed or widened on another device: the machine's half is read again with it.
  const readFor = useRef(listKey);
  useEffect(() => {
    if (readFor.current === listKey) return;
    readFor.current = listKey;
    ask();
  }, [listKey]);

  if (absent) return <Empty>{machineName} needs a newer daemon to list its devices.</Empty>;
  if (unread) {
    return (
      <Group title={WHO_CAN_OPEN}>
        <Empty
          failed
          action={
            <Button size="sm" onClick={askAgain}>
              Try again
            </Button>
          }
        >
          Could not read this machine's devices.
        </Empty>
      </Group>
    );
  }

  const setLock = (on: boolean): Promise<void> => {
    const daemon = store.daemonFor(machineId);
    if (daemon === undefined) return Promise.resolve();
    const label = deviceLabel();
    const key = nativeBoot()?.devicePublicKey ?? null;
    setBusy(true);
    setError(null);
    return daemon
      .setDeviceLock(on, label === null || key === null ? null : { publicKey: key, ...label })
      .then(take)
      .finally(() => setBusy(false));
  };

  const rows = answer === null ? null : deviceRows(answer);
  const lead = <AccessLead place={local ? "this computer" : machineName} hides={managed} />;

  /** One press at a time; what is drawn is only ever what the machine and the server answered. */
  const change = async (next: AccessChange): Promise<void> => {
    setBusy(true);
    setFailed(null);
    try {
      const after = await store.changeAccess(machineId, next);
      if (after === null) return;
      take(after.answer, after.visibility);
      setPeople(after.people);
      const joined = next.what === "person" && next.on ? after.people.find((person) => person.ref === next.ref) : undefined;
      if (joined !== undefined) {
        toast("ok", letIn(after.answer, after.visibility, joined) ? `${joined.name} is let in.` : `${joined.name} can ask to be let in now.`);
      }
    } catch (cause) {
      // Part of it may have landed, so the list is read rather than guessed at.
      ask();
      if (cause instanceof KeyMovedError) {
        // Pressed again as it was, it would be refused again: the new code is drawn, and compared from the start.
        askPeople();
        toast("error", errorText(cause));
        return;
      }
      setFailed({ change: next, text: errorText(cause) });
    } finally {
      setBusy(false);
    }
  };

  if (managed) {
    if (answer === null || people === null || rows === null || seen === undefined) {
      return (
        <>
          {lead}
          <Group>
            <SkeletonRow />
          </Group>
        </>
      );
    }
    const others = answer.lock ? otherRows(answer, people).filter((row) => row.state === "known") : [];
    return (
      <>
        {lead}
        {rows.waiting.length > 0 && (
          <Group title="Waiting">
            <DeviceTable
              machineId={machineId}
              rows={rows.waiting}
              you={answer.you}
              locked
              onChanged={take}
              // One of the account's own is let in at the server too, or it would be let in to a machine it is not shown.
              onLetIn={(row) => {
                const person = people.find((one) => one.publicKey !== null && one.publicKey === row.publicKey);
                return person?.publicKey == null ? null : change({ what: "person", ref: person.ref, on: true, publicKey: person.publicKey });
              }}
            />
          </Group>
        )}
        <VisibleTo
          machine={machine}
          local={local}
          answer={answer}
          visibility={seen}
          people={people}
          busy={busy}
          failed={failed}
          onChange={change}
        />
        {others.length > 0 && (
          <Group title="Also let in">
            <DeviceTable machineId={machineId} rows={others} you={answer.you} locked onChanged={take} />
          </Group>
        )}
      </>
    );
  }

  return (
    <>
      {lead}
      {rows !== null && rows.waiting.length > 0 && (
        <Group title="Waiting">
          <DeviceTable machineId={machineId} rows={rows.waiting} you={answer?.you ?? null} locked onChanged={take} />
        </Group>
      )}

      {answer !== null && (
        <Group error={error}>
          {/* Only the widening is confirmed: locking narrows who gets in, unlocking hands that back to the server. */}
          <TwoStep
            armed={unlocking}
            onArm={setUnlocking}
            align="end"
            className={unlocking ? TWO_STEP_ROW : ""}
            rest={
              <SwitchRow
                title="Only the devices below"
                subline={answer.lock ? "A new device waits here for approval." : "Any device you sign in on gets in."}
                on={answer.lock}
                busy={busy}
                onToggle={() => {
                  if (answer.lock) setUnlocking(true);
                  else void setLock(true).catch((cause: unknown) => setError(errorText(cause)));
                }}
              />
            }
            question={`Let any signed-in device reach ${machineName}?`}
            consequence="The server alone decides again."
            act={{ label: "Unlock" }}
            onAct={() => setLock(false)}
          />
        </Group>
      )}

      {/* Unlocked, this is who came by and holds nobody out, so its title may not say "can" (Q3.777). */}
      <Group title={answer?.lock === true ? WHO_CAN_OPEN : "Who has opened it"}>
        {rows === null && <SkeletonRow />}
        {rows !== null && rows.known.length === 0 && <EmptyRow>No other device has opened it yet.</EmptyRow>}
        {rows !== null && rows.known.length > 0 && (
          <DeviceTable
            machineId={machineId}
            rows={rows.known}
            you={answer?.you ?? null}
            locked={answer?.lock === true}
            onChanged={take}
          />
        )}
      </Group>
    </>
  );
}

/** The one line this screen carries: a list of devices beside a list of machines reads as more machines without it (Q3.777). */
function AccessLead({ place, hides }: { place: string; hides: boolean }): ReactNode {
  return (
    <p className="px-4 text-sm text-muted">
      Which devices {hides ? "see" : "can open"} <bdi>{place}</bdi> and its chats.
    </p>
  );
}

/** Fixed columns: a row that arms its TwoStep spans both, and an auto layout would reflow the others under it. */
function DeviceTable({
  machineId,
  rows,
  you,
  locked,
  onChanged,
  onLetIn,
}: {
  machineId: MachineId;
  rows: DeviceView[];
  you: string | null;
  /** Off, nothing here holds a device out: taking a row away would only have it listed again, so none is offered. */
  locked: boolean;
  onChanged: (next: DevicesAnswer) => void;
  /** Lets the row in by more than this machine's word, or null where that is all there is to it. */
  onLetIn?: (row: DeviceView) => Promise<void> | null;
}): ReactNode {
  return (
    <table className={`${TABLE} table-fixed`}>
      <colgroup>
        <col />
        {locked && <col className="w-44" />}
      </colgroup>
      <tbody>
        {rows.map((row) => (
          <DeviceRow key={row.id} machineId={machineId} row={row} you={you} locked={locked} onChanged={onChanged} onLetIn={onLetIn} />
        ))}
      </tbody>
    </table>
  );
}

function DeviceRow({
  machineId,
  row,
  you,
  locked,
  onChanged,
  onLetIn,
}: {
  machineId: MachineId;
  row: DeviceView;
  you: string | null;
  locked: boolean;
  onChanged: (next: DevicesAnswer) => void;
  onLetIn: ((row: DeviceView) => Promise<void> | null) | undefined;
}): ReactNode {
  const [confirming, setConfirming] = useState<"approve" | "remove" | null>(null);
  const name = deviceName(row);
  const pending = row.state === "pending";
  const own = !removable(row, you);
  const now = Date.now();

  const approve = (): Promise<void> => {
    const more = onLetIn?.(row) ?? null;
    if (more !== null) return more;
    const daemon = store.daemonFor(machineId);
    if (daemon === undefined) return Promise.resolve();
    return daemon.approveDevice(row.id).then((next) => {
      toast("ok", `${name} is let in.`);
      onChanged(next);
    });
  };

  const remove = (): Promise<void> => {
    const daemon = store.daemonFor(machineId);
    if (daemon === undefined) return Promise.resolve();
    return daemon.removeDevice(row.id).then(onChanged);
  };

  // One TwoStep for both acts, so arming one hides the other's button; armed, it takes the whole row.
  const decision = (
    <TwoStep
      armed={confirming !== null}
      onArm={(next) => {
        if (!next) setConfirming(null);
      }}
      align="end"
      question={
        <>
          {confirming === "approve" ? "Let " : pending ? "Deny " : "Remove "}
          <bdi>{name}</bdi>
          {confirming === "approve" ? " in?" : "?"}
        </>
      }
      consequence={
        confirming === "approve"
          ? approveOnly(row.code)
          : pending
            ? "It can ask again."
            : "It has to be let in again."
      }
      act={
        confirming === "approve"
          ? { label: "Let in", ariaLabel: `Let ${name} in` }
          : { label: pending ? "Deny" : "Remove", danger: true, icon: Trash2, ariaLabel: `${pending ? "Deny" : "Remove"} ${name}` }
      }
      onAct={confirming === "approve" ? approve : remove}
      onFailure={(cause) => toast("error", errorText(cause))}
      // Letting in is the act that widens who reaches the machine, so it stays last: a double tap lands on Cancel, never on it.
      rest={
        <span className="ml-auto flex gap-2">
          <Button size="sm" onClick={() => setConfirming("remove")}>
            {pending ? "Deny" : "Remove"}
          </Button>
          {pending && (
            <Button size="sm" tone="primary" onClick={() => setConfirming("approve")}>
              Let in
            </Button>
          )}
        </span>
      }
    />
  );

  if (confirming !== null) {
    return (
      <tr className="border-t border-edge first:border-t-0">
        <td colSpan={2} className={TD}>
          {decision}
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-edge first:border-t-0">
      <td className={TD}>
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate font-medium">
            <bdi>{name}</bdi>
          </span>
          {/* One badge per row: this device, then a machine. */}
          {own ? (
            <span className="shrink-0">
              <Badge tone="strong">this device</Badge>
            </span>
          ) : (
            row.kind === "machine" && (
              <span className="shrink-0">
                <Badge>machine</Badge>
              </span>
            )
          )}
        </span>
        {/* Compared with the waiting device's own screen, so it shares a line with nothing the device chose (Q1.656). */}
        {pending && row.code !== null && (
          <span className={`block text-muted ${CODE}`}>
            <span className="sr-only">code </span>
            {row.code}
          </span>
        )}
        <span className="block truncate text-2xs text-faint">
          {row.platform !== null && row.platform.length > 0 ? `${platformName(row.platform)} · ` : ""}
          {pending
            ? `asked ${shortDuration(Math.max(0, now - row.lastSeenAt))} ago`
            : own
              ? "in use"
              : `opened it ${shortDuration(Math.max(0, now - row.lastSeenAt))} ago`}
        </span>
      </td>
      {locked && <td className={`${TD} text-right`}>{!own && decision}</td>}
    </tr>
  );
}
