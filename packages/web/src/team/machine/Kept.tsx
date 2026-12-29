import { Link } from "@reemoat/ui";
import { Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { formatBytes } from "../../paths";
import { Button, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { day, taskKey } from "../parts";
import { href } from "../route";
import type { KeptFolder } from "../types";
import { Part } from "./Part";

/** Working folders runs left on the machine; nothing is shown where there are none. */
export function Kept({ machineId }: { machineId: string }): ReactNode {
  const { store, state } = useApp();
  const [copies, setCopies] = useState<KeptFolder[]>([]);
  const [armed, setArmed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    store.client
      .kept(machineId)
      .then((all) => !gone && setCopies(all))
      .catch(() => {
        // A daemon that keeps no list has nothing to show.
      });
    return () => {
      gone = true;
    };
  }, [store, machineId]);
  if (copies.length === 0) return null;
  // Whose it is, by what the machine knows: a task's number in one workspace, or a chat or document.
  const whose = (one: KeptFolder): ReactNode => {
    const ownWorkspace = !one.name.startsWith("work.") || one.name.split(".")[1] === state.workspace?.id.slice(0, 24);
    const task = ownWorkspace && /^\d+$/.test(one.task) ? state.tasks.find((each) => each.number === Number(one.task)) : undefined;
    if (task !== undefined) return <Link href={href.task(task.id)}>{`${taskKey(task)} ${task.title}`}</Link>;
    const [, kind, number] = /^(chat|doc|fire)-(\d+)$/.exec(one.task) ?? [];
    if (kind !== undefined) return `${kind === "chat" ? "Chat" : kind === "doc" ? "Document" : "Autopilot run"} ${number}`;
    return /^\d+$/.test(one.task) ? `Task ${one.task}` : one.task || one.name;
  };
  return (
    <Part title="Folders left behind">
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      <ul>
        {copies.map((one) => (
          <li key={one.name} className="border-b border-edge py-2 last:border-b-0">
            <p className="text-sm wrap-anywhere">
              {whose(one)}
              {one.branch !== "" && <code className="ml-2 text-xs text-muted">{one.branch}</code>}
            </p>
            <p className="text-xs text-faint wrap-anywhere">{[one.name.startsWith("work.") ? "" : one.name, formatBytes(one.bytes), `since ${day(one.since)}`, one.why.replaceAll("_", " ")].filter(Boolean).join(" · ")}</p>
            <TwoStep
              align="end"
              armed={armed === one.name}
              onArm={(next) => setArmed(next ? one.name : null)}
              question="Remove this folder?"
              consequence="Work in it that was not committed is deleted, and commits that are on no server."
              act={{ label: "Remove folder", icon: Trash2, danger: true }}
              onAct={async () => {
                setError(null);
                setCopies(await store.client.removeKept(machineId, one.name));
                setArmed(null);
              }}
              onFailure={(cause) => setError(errorText(cause))}
              rest={
                <Button size="sm" tone="ghost" ariaLabel={`Remove the folder of ${one.task || one.name}`} onClick={() => setArmed(one.name)}>
                  Remove
                </Button>
              }
            />
          </li>
        ))}
      </ul>
    </Part>
  );
}
