import { ActionMenu, Button, ButtonWords, PanelRename, type MenuItem } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";

const DOUBLE_MS = 250;

export function ChatName({ title, items, renaming, onRename, onDone }: { title: string; items: () => MenuItem[]; renaming: boolean; onRename: () => void; onDone: (next: string | null) => void }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const waiting = useRef<number | null>(null);
  const [menu, setMenu] = useState<MenuItem[] | null>(null);
  useEffect(() => () => window.clearTimeout(waiting.current ?? undefined), []);
  const press = (): void => {
    if (waiting.current !== null) {
      window.clearTimeout(waiting.current);
      waiting.current = null;
      return onRename();
    }
    waiting.current = window.setTimeout(() => {
      waiting.current = null;
      setMenu(items());
    }, DOUBLE_MS);
  };
  return (
    <>
      <div data-rename-home="" className="flex min-w-0">
        {renaming ? (
          <ButtonWords>
            <PanelRename hug value={title} label="Chat title" max={200} onDone={onDone} onCancel={() => onDone(null)} />
          </ButtonWords>
        ) : (
          <Button ref={button} size="sm" kind="quiet" flush="start" expanded={menu !== null} haspopup="menu" title={title} onClick={press}>{title}</Button>
        )}
      </div>
      {menu !== null && <ActionMenu anchor={button} label="Chat actions" items={menu} onClose={() => setMenu(null)} />}
    </>
  );
}
