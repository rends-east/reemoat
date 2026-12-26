import { BookOpen, Bug, CircleHelp, GitBranch, History } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { Icon, TAP_GROW_Y } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import type { MenuItem } from "../../ui/kit/menuModel";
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
  const [version, setVersion] = useState<string | null>(null);
  const links = useRef<(HTMLAnchorElement | null)[]>([]);
  useEffect(() => {
    let live = true;
    // Without an answer the menu is drawn without a version.
    store.client.health().then((found) => live && setVersion(found.version), () => {});
    return () => {
      live = false;
    };
  }, [store]);
  const items: MenuItem[] = [
    ...LINKS.map(([label, , icon], at): MenuItem => ({ kind: "act", label, icon, onPick: () => links.current[at]?.click() })),
    ...(version === null ? [] : ([{ kind: "line" }, { kind: "heading", label: `Server version ${version}` }] satisfies MenuItem[])),
  ];
  return (
    <>
      <ActionMenu anchor={anchor} label="Help" items={items} onClose={onClose} />
      {LINKS.map(([label, to], at) => (
        <a key={label} ref={(node) => void (links.current[at] = node)} href={to} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true" className="hidden">
          {label}
        </a>
      ))}
    </>
  );
}
