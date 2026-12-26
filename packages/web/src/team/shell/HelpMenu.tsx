import { BookOpen, Bug, CircleHelp, GitBranch, History } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Icon, MENU_BOX, menuRow, TAP_GROW_Y } from "../../ui/bits";
import { LAYER, useDismissible } from "../../ui/overlay";
import { useApp } from "../context";

const REPO = "https://github.com/rends-east/reemoat";
export const DOCS = `${REPO}/blob/main/docs/TEAM.md`;

const LINKS: readonly (readonly [string, string, ComponentType<{ size?: number | string; className?: string }>])[] = [
  ["Documentation", DOCS, BookOpen],
  ["What's new", `${REPO}/blob/main/CHANGELOG.md`, History],
  ["GitHub", REPO, GitBranch],
  ["Report a problem", `${REPO}/issues/new`, Bug],
];

/** The question mark of the rail, and the menu that stands to its right. */
export function HelpButton({ labelled }: { labelled: boolean }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label="Help"
        title="Help"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`tap press relative flex flex-col items-center justify-center gap-0.5 rounded-md ${labelled ? "w-full py-1.5" : `h-9 w-9 ${TAP_GROW_Y}`} ${open ? "bg-raised text-fg" : "text-muted hover:bg-raised hover:text-fg"}`}
      >
        <Icon as={CircleHelp} size={18} />
        {labelled && <span className="text-2xs">Help</span>}
      </button>
      {open && <Beside anchor={button} onClose={() => setOpen(false)} />}
    </>
  );
}

function Beside({ anchor, onClose }: { anchor: RefObject<HTMLButtonElement | null>; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const panel = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState({ left: 60, bottom: 8 });
  const [version, setVersion] = useState<string | null>(null);
  // Before the menu leaves the page, while the focus is still known to be in it.
  const leave = (): void => {
    if (panel.current?.contains(document.activeElement) === true) anchor.current?.focus();
    onClose();
  };
  useDismissible("menu", leave, true);
  useEffect(() => {
    let live = true;
    // Without an answer the menu is drawn without a version.
    store.client.health().then((found) => live && setVersion(found.version), () => {});
    return () => {
      live = false;
    };
  }, [store]);
  useLayoutEffect(() => {
    const box = anchor.current?.getBoundingClientRect();
    if (box !== undefined) setSpot({ left: box.right + 12, bottom: Math.max(8, window.innerHeight - box.bottom) });
  }, [anchor]);
  const items = (): HTMLElement[] => [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  useEffect(() => {
    items()[0]?.focus();
    const outside = (event: Event): void => {
      const target = event.target as Node;
      if (panel.current?.contains(target) !== true && anchor.current?.contains(target) !== true) onClose();
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, []);
  const keys = (event: KeyboardEvent): void => {
    if (event.key === "Tab") return leave();
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  };
  return createPortal(
    <div ref={panel} role="menu" aria-label="Help" onKeyDown={keys} className={`fixed ${MENU_BOX} ${LAYER.toast} w-56 max-w-[calc(100vw-7rem)]`} style={spot}>
      {LINKS.map(([label, to, icon]) => (
        <a key={label} role="menuitem" href={to} target="_blank" rel="noreferrer" onClick={onClose} className={`${menuRow("center")} hover:bg-raised focus:bg-raised`}>
          <Icon as={icon} size={14} />
          <span className="min-w-0 flex-1">{label}</span>
          <span aria-hidden="true" className="text-faint">↗</span>
        </a>
      ))}
      {version !== null && (
        <>
          <span className="my-1 block h-px bg-edge" />
          <p className="px-2.5 py-1 text-xs text-faint">Server version {version}</p>
        </>
      )}
    </div>,
    document.body,
  );
}
