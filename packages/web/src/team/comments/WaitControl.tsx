import { ActionMenu, WaitPill, type MenuItem } from "@reemoat/ui";
import { useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { PersonAvatar } from "../parts";
import type { Task } from "../types";
import { memberName, peopleRows } from "./peopleRows";
import { useSeers } from "./seers";
import { signWords, withPerson, withRun, withSkip, type RunWay, type Start } from "./start";

const RUNS: readonly { value: RunWay; label: string; hint: string }[] = [
  { value: "now", label: "Add to current run", hint: "The agent gets it now" },
  { value: "after", label: "Start after this run", hint: "When the current one ends" },
  { value: "over", label: "Stop and start over", hint: "Stops the current run now" },
];

export function WaitControl({
  task,
  agents,
  start,
  running,
  usual,
  editing,
  onChange,
  onOpen,
}: {
  task: Task;
  agents: readonly { id: string; name: string }[];
  start: Start;
  running: boolean;
  usual: RunWay;
  editing: boolean;
  onChange: (next: Start) => void;
  onOpen: (open: boolean) => void;
}): ReactNode {
  const { state } = useApp();
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const seers = useSeers(task, open && !editing);
  const me = state.me?.id ?? "";
  const skipped = agents.filter((one) => start.skip.includes(one.id));
  const people = editing ? [] : start.people;
  const way = running && start.run !== null && start.run !== usual && !(editing && start.run === "now") ? start.run : null;
  const plain = people.length === 0 && skipped.length === 0;
  const known = [...state.members, ...seers];
  const label = signWords({ agents: agents.map((one) => one.name), people: people.map((id) => memberName(known, id)), skipped: skipped.map((one) => one.name), run: way });
  const toggle = (next: boolean): void => {
    setOpen(next);
    onOpen(next);
  };
  const offered = editing ? [] : [...new Set([...seers.map((one) => one.userId), ...people])].filter((id) => id !== me);
  const items = (): MenuItem[] => {
    const ways = RUNS.filter((one) => !(editing && one.value === "now"));
    return [
      ...(running ? ways.map((one): MenuItem => ({ kind: "pick", label: one.label, hint: one.hint, checked: plain && (way ?? usual) === one.value, keep: true, aside: true, onPick: () => onChange(withRun(one.value)) })) : []),
      { kind: "line" },
      ...(offered.length === 0 ? [] : [{ kind: "heading" as const, label: "Start after an answer from" }, ...peopleRows(known, offered, people, (id) => onChange(withPerson(start, id)))]),
      { kind: "line" },
      ...agents.map((one): MenuItem => ({ kind: "pick", label: `Do not start ${one.name}`, checked: start.skip.includes(one.id), keep: true, aside: true, onPick: () => onChange(withSkip(start, one.id)) })),
    ];
  };
  return (
    <>
      <WaitPill
        ref={button}
        on={!plain || way !== null}
        label={label}
        expanded={open}
        faces={people.map((id) => ({ key: id, face: <PersonAvatar id={id} name={memberName(known, id)} size={20} /> }))}
        onPress={() => toggle(!open)}
      />
      {open && <ActionMenu anchor={button} label={label} items={items()} search={!editing && (offered.length > 0 || state.members.some((one) => one.userId !== me && one.role !== "guest"))} onClose={() => toggle(false)} />}
    </>
  );
}
