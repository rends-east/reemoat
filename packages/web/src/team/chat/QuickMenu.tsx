import { SquareSlash } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { IconButton, LINK, menuRow } from "../../ui/bits";
import { Popover } from "../../ui/kit/Popover";
import { href } from "../route";
import { Runner } from "../processes/HandlerMark";
import type { QuickAction } from "./model";
import { useQuickActions, useRunnerName } from "./quick";
import { SMALL_HEADING } from "../parts";

/** The workspace's and one's own quick actions; in a chat only those its agent can run. */
export function QuickMenu({ onRun, disabled = false, agentId }: { onRun: (action: QuickAction) => void; disabled?: boolean; agentId?: string }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <IconButton ref={button} icon={SquareSlash} label="Quick actions" size="chip" expanded={open} haspopup="dialog" disabled={disabled} onClick={() => setOpen(!open)} />
      {open && (
        <Popover anchor={button} label="Quick actions" holds="rows" width="16rem" onClose={() => setOpen(false)}>
          <Actions
            agentId={agentId}
            onRun={(action) => {
              setOpen(false);
              onRun(action);
            }}
          />
        </Popover>
      )}
    </>
  );
}

function Actions({ onRun, agentId }: { onRun: (action: QuickAction) => void; agentId: string | undefined }): ReactNode {
  const { actions, error } = useQuickActions();
  const runner = useRunnerName();
  if (error !== null) return <p role="alert" className="px-2.5 py-2 text-xs text-danger">{error}</p>;
  if (actions === null) return <p className="px-2.5 py-2 text-xs text-muted">Loading…</p>;
  const active = actions.filter((one) => one.status === "active" && (agentId === undefined || one.target === null || (one.target.type === "agent" && one.target.id === agentId)));
  return (
    <>
      <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>Quick actions</p>
      {active.map((one) => (
        <button key={one.id} type="button" title={runner(one) === null ? one.text : `Runs as ${runner(one)!}`} onClick={() => onRun(one)} className={`${menuRow("center")} hover:bg-raised`}>
          <span className="min-w-0 flex-1 truncate">{one.title}</span>
          {one.target !== null && <Runner handler={one.target} />}
        </button>
      ))}
      {active.length === 0 && (
        <p className="px-2.5 py-1 text-xs text-muted">
          None yet. <a href={href.setting("quick-actions")} className={LINK}>Add one in Settings</a>.
        </p>
      )}
    </>
  );
}
