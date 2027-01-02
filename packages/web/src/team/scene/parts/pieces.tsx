import { ChevronDown, Ellipsis, Plus, X } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { AgentGlyph } from "../../../ui/AgentIcons";
import type { Box } from "./timeline";

export const place = (box: Partial<Box>): CSSProperties => ({
  ...(box.x !== undefined && { left: box.x }),
  ...(box.y !== undefined && { top: box.y }),
  ...(box.width !== undefined && { width: box.width }),
  ...(box.height !== undefined && { height: box.height }),
});

export function Spot({ box, name, className = "", children }: { box: Partial<Box>; name?: string; className?: string; children?: ReactNode }): ReactNode {
  return (
    <div className={`sc-spot ${className}`} data-n={name} style={place(box)}>
      {children}
    </div>
  );
}

export type Who = "builder" | "ada" | "max";

export function Face({ who }: { who: Who }): ReactNode {
  return <span className={who === "max" ? "sc-face sc-person" : "sc-face"}>{who === "max" ? "M" : <AgentGlyph agent={who === "builder" ? "claude" : "codex"} size={12} />}</span>;
}

export function Act({ name, large = false, children }: { name?: string | undefined; large?: boolean; children: ReactNode }): ReactNode {
  return (
    <span className={large ? "sc-act-icon sc-act-large" : "sc-act-icon"} data-n={name === undefined ? undefined : `${name}.button`}>
      {children}
      {name !== undefined && (
        <>
          <span className="sc-act-over" data-n={`${name}.hover`}>
            {children}
          </span>
          <span className="sc-act-over sc-act-down" data-n={`${name}.down`}>
            {children}
          </span>
        </>
      )}
    </span>
  );
}

export function PageHead({ title, add, menu = true }: { title: string; add?: string; menu?: boolean }): ReactNode {
  return (
    <>
      <div className="sc-title">
        {title}
        {menu && <ChevronDown size={14} />}
      </div>
      {add !== undefined && (
        <div className="sc-head-acts">
          <Act large>
            <Ellipsis size={16} />
          </Act>
          <Act name={add}>
            <Plus size={16} />
          </Act>
        </div>
      )}
    </>
  );
}

export function Card({ box, name, className = "", children }: { box: Partial<Box>; name?: string; className?: string; children?: ReactNode }): ReactNode {
  return (
    <div className={`sc-card ${className}`} data-n={name} style={place(box)}>
      {children}
    </div>
  );
}

export function Bar({ x, y, width, height = 8, round = false }: { x: number; y: number; width: number; height?: number; round?: boolean }): ReactNode {
  return <div className={round ? "sc-bar sc-round" : "sc-bar"} style={place({ x, y, width, height })} />;
}

export function Scrim({ name = "scrim" }: { name?: string }): ReactNode {
  return <div className="sc-scrim" data-n={name} />;
}

export function Window({ name, size, title, quiet = false, over, children }: { name: string; size: { width: number; height: number }; title: string; quiet?: boolean; over?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <>
      <div className="sc-window-shade" data-n={`${name}.shade`} style={place({ width: size.width, height: size.height })} />
      <div className="sc-window" data-n={name} style={place({ width: size.width, height: size.height })}>
        <div className="sc-window-body" data-n={`${name}.body`}>
          <span className={quiet ? "sc-window-name sc-window-key" : "sc-window-name"}>{title}</span>
          <span className="sc-window-close">
            <X size={16} />
          </span>
          {children}
        </div>
        {over}
      </div>
    </>
  );
}

export function List({ name, box, rows }: { name: string; box: { x: number; y: number; width: number }; rows: readonly { key: string; who?: Who; words: string; press?: string }[] }): ReactNode {
  return (
    <div className="sc-menu" data-n={name} style={place(box)}>
      {rows.map((row) => (
        <div key={row.key} className="sc-row" data-n={row.press}>
          <div className="sc-wash" data-n={`row.${row.key}`} />
          {row.who !== undefined && <Face who={row.who} />}
          <span>{row.words}</span>
        </div>
      ))}
    </div>
  );
}

export function Lit({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <div className="sc-lit" data-n={`${name}.lit`}>
      {children}
    </div>
  );
}

export function Button({ name, box, words, tone = "finish", waits = tone === "finish" }: { name: string; box: Box; words: string; tone?: "finish" | "act"; waits?: boolean }): ReactNode {
  const kind = tone === "finish" ? "sc-button" : "sc-button sc-act";
  const body = (
    <>
      <div className={tone === "finish" ? "sc-wash sc-finish-hover" : "sc-wash sc-act-hover"} data-n={`${name}.hover`} />
      <span>{words}</span>
    </>
  );
  return (
    <div className={waits ? `${kind} sc-waits` : kind} data-n={`${name}.button`} style={place(box)}>
      {waits ? (
        <>
          <span>{words}</span>
          <Lit name={name}>{body}</Lit>
        </>
      ) : (
        body
      )}
    </div>
  );
}

export function Typed({ name, text, hint, x, y }: { name: string; text: string; hint: string; x: number; y: number }): ReactNode {
  return (
    <span className="sc-typed" style={place({ x, y })}>
      <span className="sc-hint" data-n={`${name}.hint`}>{hint}</span>
      <i className="sc-caret" data-n={`${name}.caret0`} />
      {[...text].map((letter, index) => (
        <span key={index} className="sc-letter">
          <span data-n={`${name}.letter${index}`}>{letter}</span>
          <i className="sc-caret sc-after" data-n={`${name}.caret${index + 1}`} />
        </span>
      ))}
    </span>
  );
}

export function Turning({ name, x, y }: { name: string; x: number; y: number }): ReactNode {
  return (
    <svg className="sc-turn" data-n={name} style={place({ x: x - 14, y: y - 14 })} width="28" height="28" viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="12.5" pathLength="1" />
    </svg>
  );
}

export function Tick({ name, x, y, empty = false }: { name: string; x: number; y: number; empty?: boolean }): ReactNode {
  return (
    <>
      <svg className="sc-tick" style={place({ x: x - 12, y: y - 12 })} width="24" height="24" viewBox="0 0 24 24">
        {empty && <circle className="sc-tick-empty" cx="12" cy="12" r="10" />}
        <circle data-n={`${name}.circle`} cx="12" cy="12" r="10" pathLength="1" transform="rotate(-90 12 12)" />
        <path data-n={`${name}.check`} d="M7.5 12.4l3 3 6-6.4" pathLength="1" />
      </svg>
      <span className="sc-ripple" data-n={`${name}.ripple`} style={place({ x: x - 11, y: y - 11 })} />
    </>
  );
}

export function Pointer(): ReactNode {
  return (
    <>
      <svg className="sc-ring" data-n="ring" width="60" height="60" viewBox="-30 -30 60 60">
        <circle data-n="ring.circle" r="26" vectorEffect="non-scaling-stroke" />
      </svg>
      <svg className="sc-pointer" data-n="pointer" width="20" height="22" viewBox="0 0 20 22">
        <path d="M1 1v16.4l4-3.8 2.7 6.3 3-1.3-2.7-6.2h5.6z" />
      </svg>
    </>
  );
}
