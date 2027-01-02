import { Plus } from "lucide-react";
import { Locked, Confirm, IconButton, MoreMenu, SideNote, SideRow } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useStatuses } from "../parts";
import { statusName as nameIn } from "../statuses";
import { MEMBERS_ONLY, rightsOf } from "../roles";
import { Fold } from "../task/Fold";
import { pullLine } from "../task/model";
import type { Task } from "../types";
import { useGit } from "./hooks";
import { Outside, PullMark } from "./Marks";
import { autoLine, blockTitle, isMergeRequest, pullNumber, refusalWords, switchShown } from "./model";
import type { Pull, TaskPulls } from "./types";

const FIRST = 3;

export function usePulls(task: Task): TaskPulls | null {
  const { store, state } = useApp();
  const git = useGit();
  const held = git.pulls.get(task.id);
  const { epoch } = git;
  const hidden = state.workspace?.github?.sidebar === false;
  useEffect(() => {
    if (!hidden) void store.git.loadPulls(task.id);
  }, [store, task.id, hidden, epoch]);
  return hidden || held === undefined || held === "failed" || held.pulls.length === 0 ? null : held;
}

export function PullsSection({ task, held, onLink }: { task: Task; held: TaskPulls; onLink: () => void }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const statusName = (id: string): string => nameIn(statuses, id);
  const [all, setAll] = useState(false);
  const writes = rightsOf(state.workspace?.role).write;
  const change = async (work: (w: string) => Promise<TaskPulls>): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      store.git.said(task.id, await work(w));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
  };
  const unlink = (pull: Pull): Promise<void> => change((w) => store.client.git.unlink(w, task.id, pull.id));
  const said = held.autoComplete;
  const line = autoLine(said, held.pulls, statusName);
  const title = blockTitle(held.pulls);
  const shown = all ? held.pulls : held.pulls.slice(0, FIRST);
  const on = !said.issueDisabled;

  return (
    <Fold id="pulls" title={title} act={writes ? <IconButton icon={Plus} label="Link by address" onClick={onLink} /> : undefined}>
      {shown.map((pull) => (
        <Row key={pull.id} pull={pull} writes={writes} onUnlink={() => unlink(pull)} />
      ))}
      {held.pulls.length > FIRST && <SideNote onPress={() => setAll(!all)}>{all ? "Show fewer" : `Show ${held.pulls.length - FIRST} more`}</SideNote>}
      {switchShown(said) ? (
        <Locked words={writes ? undefined : MEMBERS_ONLY}>
          <SideNote
            pressed={on}
            disabled={!writes}
            title={line.words ?? `Move to ${statusName(said.targetStatus!)} when merged`}
            onPress={() => void change((w) => store.client.git.setAutoComplete(w, task.id, on))}
          >
            {on ? `On merge → ${statusName(said.targetStatus!)}` : "On merge: nothing"}
          </SideNote>
        </Locked>
      ) : (
        said.state === "not_in_workflow" && line.words !== null && <SideNote title={line.words}>{line.words}</SideNote>
      )}
    </Fold>
  );
}

function Row({ pull, writes, onUnlink }: { pull: Pull; writes: boolean; onUnlink: () => Promise<void> }): ReactNode {
  const [armed, setArmed] = useState(false);
  const merge = isMergeRequest(pull);
  const name = `${pull.repo}${pullNumber(merge, pull.number)}`;
  const said = pullLine(pull, pullNumber(merge, pull.number));
  return (
    <SideRow
      mark={<PullMark state={pull.state} merge={merge} />}
      title={<span title={`${name}: ${pull.title}`}><Outside url={pull.url}>{pull.title}</Outside></span>}
      line={said.words}
      {...(said.said === null ? {} : { sub: <span title={said.said}>{said.said}</span>, subTone: said.bad ? ("danger" as const) : ("muted" as const) })}
      {...(writes ? { more: <MoreMenu label={`More for ${name}`} items={[{ kind: "act", label: "Unlink", onPick: () => setArmed(true) }]} /> } : {})}
    >
      {armed && (
        <Confirm
          title={`Unlink ${name}?`}
          confirm="Unlink"
          onClose={() => setArmed(false)}
          onConfirm={() => {
            setArmed(false);
            void onUnlink();
          }}
        >
          It will not link itself again.
        </Confirm>
      )}
    </SideRow>
  );
}
