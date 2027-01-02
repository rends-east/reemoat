import { ActionMenu, WaitLine } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import type { Comment, Task } from "../types";
import { memberName, peopleRows } from "./peopleRows";
import { useSeers } from "./seers";

export const awaitsMe = (comment: Comment, me: string | undefined): boolean => comment.waiting?.for.some((one) => one.personId === me && one.answeredAt === null) ?? false;

export function HeldLine({ task, comment }: { task: Task; comment: Comment }): ReactNode {
  const { store, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const pending = (comment.waiting?.for ?? []).filter((one) => one.answeredAt === null).map((one) => one.personId);
  const answered = (comment.waiting?.for ?? []).filter((one) => one.answeredAt !== null).map((one) => one.personId);
  const key = pending.join();
  const [picked, setPicked] = useState<readonly string[]>(pending);
  const chosen = useRef<readonly string[]>(pending);
  const sent = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    chosen.current = pending;
    setPicked(pending);
  }, [key]);
  const seers = useSeers(task, open);
  if (comment.waiting == null || pending.length === 0) return null;
  const me = state.me?.id;
  const mine = awaitsMe(comment, me);
  const author = comment.author.type === "person" ? comment.author.id : "";
  const may = rights.write && (author === me || rights.people);
  const name = (id: string): string => memberName([...state.members, ...seers], id);
  const agents = comment.waiting.agentIds;
  const who = agents.length === 1 ? (state.agents.find((one) => one.id === agents[0])?.name ?? "The agent") : "Agents";
  const send = (next: string[]): void => {
    sent.current = sent.current.then(() => store.changeAwaited(comment.id, next));
  };
  const toggle = (id: string): void => {
    const next = chosen.current.includes(id) ? chosen.current.filter((one) => one !== id) : [...chosen.current, id];
    chosen.current = next;
    setPicked(next);
    send([...next]);
  };
  const offered = [...new Set([...seers.map((one) => one.userId), ...pending])].filter((id) => id !== author && !answered.includes(id));
  return (
    <>
      <WaitLine
        words={mine ? `${name(author)} waits for your answer` : `${who} ${agents.length === 1 ? "starts" : "start"} after`}
        names={mine ? [] : pending.map((id) => ({ key: id, name: name(id), face: <PersonAvatar id={id} name={name(id)} size={16} /> }))}
        {...(may && !mine && { pick: { label: "Whose answers are awaited", expanded: open, ref: button, onPress: () => setOpen(!open) } })}
        {...(may && { act: { label: "Start now", onPress: () => send([]) } })}
      />
      {open && <ActionMenu anchor={button} label="Start after an answer from" items={[{ kind: "heading", label: "Start after an answer from" }, ...peopleRows([...state.members, ...seers], offered, picked, toggle)]} search onClose={() => setOpen(false)} />}
    </>
  );
}
