import { ActionMenu, Button, Inline, type MenuItem } from "@reemoat/ui";
import { CircleDashed } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import type { Task } from "../types";

const FACES = 3;
/** From this many people the pick is searched. */
const SEARCH_FROM = 8;

/** Whether you follow the task, on one press, and who does: a press on the faces adds and takes off. */
export function Follow({ task }: { task: Task }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [open, setOpen] = useState<"leave" | "people" | null>(null);
  const word = useRef<HTMLDivElement | null>(null);
  const faces = useRef<HTMLDivElement | null>(null);
  const list = state.followers.get(task.id);
  useEffect(() => {
    void store.box.loadFollowers(task.id);
  }, [store, task.id]);
  if (list === undefined) return null;
  const me = state.me?.id;
  const mine = list.some((one) => one.userId === me);
  const who = list.map((one) => names.person(one.userId));
  const writes = rightsOf(state.workspace?.role).write;
  const press = (): void => {
    if (mine && task.children.total > 0) setOpen("leave");
    else void store.box.subscription(task.id, mine ? "unsubscribe" : "subscribe");
  };
  const people = (): MenuItem[] =>
    state.members.map((one) => {
      const on = list.some((other) => other.userId === one.userId);
      return {
        kind: "pick",
        label: names.person(one.userId),
        mark: <PersonAvatar id={one.userId} name={names.person(one.userId)} size={16} />,
        checked: on,
        keep: true,
        onPick: () => void store.box.subscription(task.id, on ? "unsubscribe" : "subscribe", one.userId),
      };
    });
  const stack = (
    <>
      {list.slice(0, FACES).map((one) => <PersonAvatar key={one.userId} id={one.userId} name={names.person(one.userId)} size={20} />)}
      {list.length === 0 && <Icon as={CircleDashed} size={20} />}
      {list.length > FACES && <span>+{list.length - FACES}</span>}
    </>
  );
  const said = who.length === 0 ? "Nobody follows" : who.join(", ");
  return (
    <Inline gap="2xs">
      <div ref={word}>
        <Button kind="quiet" size="sm" {...(mine && task.children.total > 0 && { haspopup: "menu" as const, expanded: open === "leave" })} onClick={press}>
          {mine ? "Unfollow" : "Follow"}
        </Button>
      </div>
      <div ref={faces} title={said}>
        {writes ? (
          <Button kind="quiet" size="sm" haspopup="menu" expanded={open === "people"} label="Followers" onClick={() => setOpen(open === "people" ? null : "people")}>
            <Inline gap="2xs">{stack}</Inline>
          </Button>
        ) : (
          <Inline gap="2xs">{stack}</Inline>
        )}
      </div>
      {open === "leave" && (
        <ActionMenu
          anchor={word}
          label="Unfollow"
          items={[
            { kind: "act", label: "This task", onPick: () => void store.box.subscription(task.id, "unsubscribe") },
            { kind: "act", label: "This task and its subtasks", onPick: () => void store.box.subscription(task.id, "unsubscribe/subtree") },
          ]}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "people" && <ActionMenu anchor={faces} label="Followers" search={state.members.length >= SEARCH_FROM} items={people()} onClose={() => setOpen(null)} />}
    </Inline>
  );
}
