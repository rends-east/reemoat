import { Plus, SquareSlash } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton, menuRow } from "../../ui/bits";
import { MenuNothing } from "@reemoat/ui";
import { Popover } from "../../ui/kit/Popover";
import { go, href } from "../route";
import { Runner } from "../processes/HandlerMark";
import type { QuickAction } from "./model";
import { useQuickActions, useRunnerName } from "./quick";
import { SMALL_HEADING } from "../parts";

export function QuickMenu({ onRun, disabled = false, agentId }: { onRun: (action: QuickAction) => void; disabled?: boolean; agentId?: string }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const [some, setSome] = useState(false);
  return (
    <>
      <IconButton ref={button} icon={SquareSlash} label="Quick actions" size="chip" expanded={open} haspopup="dialog" disabled={disabled} onClick={() => setOpen(!open)} />
      {open && (
        <Popover anchor={button} label="Quick actions" holds="rows" {...(some && { width: "16rem" })} onClose={() => setOpen(false)}>
          <Actions
            agentId={agentId}
            onSome={setSome}
            onNew={() => {
              setOpen(false);
              go(href.setting("quick-actions", "new"));
            }}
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

function Actions({ onRun, onSome, onNew, agentId }: { onRun: (action: QuickAction) => void; onSome: (some: boolean) => void; onNew: () => void; agentId: string | undefined }): ReactNode {
  const { actions, error } = useQuickActions();
  const runner = useRunnerName();
  const active = (actions ?? []).filter((one) => one.status === "active" && (agentId === undefined || one.target === null || (one.target.type === "agent" && one.target.id === agentId)));
  const none = actions !== null && error === null && active.length === 0;
  useEffect(() => onSome(active.length > 0), [active.length, onSome]);
  if (error !== null) return <p role="alert" className="px-2.5 py-2 text-xs text-danger">{error}</p>;
  if (actions === null) return <p className="px-2.5 py-2 text-xs text-muted">Loading…</p>;
  if (none) return <MenuNothing note="No quick actions yet…" act={{ icon: Plus, label: "New quick action", onPress: onNew }} />;
  return (
    <>
      <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>Quick actions</p>
      {active.map((one) => (
        <button key={one.id} type="button" title={runner(one) === null ? one.text : `Runs as ${runner(one)!}`} onClick={() => onRun(one)} className={`${menuRow("center")} hover:bg-hover`}>
          <span className="min-w-0 flex-1 truncate">{one.title}</span>
          {one.target !== null && <Runner handler={one.target} />}
        </button>
      ))}
    </>
  );
}
