import { Bot, PanelLeftClose, Plus, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { place, Spot } from "./pieces";

export const SIDE = { width: 248, top: 22, row: 28, step: 30, gap: 12, head: 18 } as const;

export function SidePanel({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <>
      <div className="sc-side-panel" />
      <span className="sc-side-title" style={place({ x: 16, y: SIDE.top + 11.5 })}>
        {title}
      </span>
      <span className="sc-side-sign" style={place({ x: 216, y: SIDE.top + 15.5 })}>
        <PanelLeftClose size={16} />
      </span>
      {children}
    </>
  );
}

export function SideStrip({ y }: { y: number }): ReactNode {
  return (
    <>
      <span className="sc-side-tab" style={place({ x: 16, y })}>
        All
      </span>
      <span className="sc-side-sign" style={place({ x: 49, y: y + 2 })}>
        <Bot size={16} />
      </span>
      <span className="sc-side-sign" style={place({ x: 81, y: y + 2 })}>
        <UsersRound size={16} />
      </span>
      <span className="sc-side-sign" style={place({ x: 216, y: y + 2 })}>
        <Plus size={16} />
      </span>
    </>
  );
}

export function SideHead({ y, title, lit = false, add = true }: { y: number; title: string; lit?: boolean; add?: boolean }): ReactNode {
  return (
    <>
      <span className={lit ? "sc-side-head sc-side-lit" : "sc-side-head"} style={place({ x: 16, y })}>
        {title}
      </span>
      {add && (
        <span className="sc-side-sign" style={place({ x: 216, y: y + 1 })}>
          <Plus size={16} />
        </span>
      )}
    </>
  );
}

export function SideNote({ y, name, words }: { y: number; name?: string; words: string }): ReactNode {
  return (
    <Spot className="sc-side-note" name={name} box={{ x: 16, y, width: 200 }}>
      {words}
    </Spot>
  );
}

export function SideRow({ y, name, icon, words, end, chosen = false }: { y: number; name?: string; icon?: ReactNode; words: string; end?: ReactNode; chosen?: boolean }): ReactNode {
  return (
    <div className={chosen ? "sc-side-row sc-side-chosen" : "sc-side-row"} data-n={name} style={place({ x: 8, y, width: 232 })}>
      <span className="sc-side-icon">{icon}</span>
      <span className="sc-side-words">{words}</span>
      {end !== undefined && <span className="sc-side-end">{end}</span>}
    </div>
  );
}
