import { SquareSlash } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton, LINK, menuRow } from "../../ui/bits";
import { Popover } from "../../ui/kit/Popover";
import { useApp } from "../context";
import { href } from "../route";
import type { QuickAction } from "./model";
import { chatErrorText } from "./words";
import { SMALL_HEADING } from "../parts";

/** The workspace's and one's own quick actions; pressing one sends its words. */
export function QuickMenu({ onRun, disabled = false }: { onRun: (action: QuickAction) => void; disabled?: boolean }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <IconButton ref={button} icon={SquareSlash} label="Quick actions" size="chip" expanded={open} haspopup="dialog" disabled={disabled} onClick={() => setOpen(!open)} />
      {open && (
        <Popover anchor={button} label="Quick actions" holds="rows" width="16rem" onClose={() => setOpen(false)}>
          <Actions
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

function Actions({ onRun }: { onRun: (action: QuickAction) => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [actions, setActions] = useState<QuickAction[] | { error: string } | null>(null);
  useEffect(() => {
    store.client.chat.quickActions(w).then(setActions, (cause) => setActions({ error: chatErrorText(cause) }));
  }, [store, w]);
  if (actions === null) return <p className="px-2.5 py-2 text-xs text-muted">Loading…</p>;
  if (!Array.isArray(actions)) return <p role="alert" className="px-2.5 py-2 text-xs text-danger">{actions.error}</p>;
  const active = actions.filter((one) => one.status === "active");
  return (
    <>
      <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>Quick actions</p>
      {active.map((one) => (
        <button key={one.id} type="button" title={one.text} onClick={() => onRun(one)} className={`${menuRow("center")} hover:bg-raised`}>
          <span className="min-w-0 flex-1 truncate">{one.title}</span>
          {one.visibility === "private" && <span className="text-2xs text-faint">yours</span>}
        </button>
      ))}
      {active.length === 0 && (
        <p className="px-2.5 py-1 text-xs text-muted">
          None yet. <a href={href.section("settings")} className={LINK}>Add one in Settings</a>.
        </p>
      )}
    </>
  );
}
