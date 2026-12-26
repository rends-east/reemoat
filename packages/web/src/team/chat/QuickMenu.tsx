import { SquareSlash } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { IconButton, LINK, Menu, menuRow, MENU_HEADING } from "../../ui/bits";
import { useApp } from "../context";
import { href } from "../route";
import type { QuickAction } from "./model";
import { chatErrorText } from "./words";

/** The workspace's and one's own quick actions; pressing one sends its words. */
export function QuickMenu({ onRun, disabled = false }: { onRun: (action: QuickAction) => void; disabled?: boolean }): ReactNode {
  return (
    <Menu
      placement="up"
      panelClassName="w-64 max-h-[50dvh] overflow-y-auto"
      className="shrink-0"
      trigger={(open, toggle) => <IconButton icon={SquareSlash} label="Quick actions" size="chip" expanded={open} haspopup="menu" disabled={disabled} onClick={toggle} />}
    >
      {(close) => (
        <Actions
          onRun={(action) => {
            close();
            onRun(action);
          }}
        />
      )}
    </Menu>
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
      <p className={MENU_HEADING}>Quick actions</p>
      {active.map((one) => (
        <button key={one.id} type="button" role="menuitem" title={one.text} onClick={() => onRun(one)} className={`${menuRow("center")} hover:bg-raised`}>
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
