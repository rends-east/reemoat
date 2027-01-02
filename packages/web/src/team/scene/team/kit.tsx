import { BarChart3, Blocks, ChevronLeft, ChevronRight, Monitor, Sparkles, Users } from "lucide-react";
import type { ReactNode } from "react";
import { AgentGlyph } from "../../../ui/AgentIcons";
import { Face, place, Spot, type Who } from "../parts/pieces";
import { SIDE, SideHead, SideNote, SidePanel, SideRow, SideStrip } from "../parts/side";
import { at, relay, round, soft, span, spring, type Box, type Part } from "../parts/timeline";
import "./kit.css";

const gone = (time: number, until: number): number => (until === Infinity ? 0 : soft(span(time, until, until + 0.22)));

export function appear(time: number, from: number, until = Infinity, lift = 8): Part {
  const up = soft(span(time, from, from + 0.28));
  return { opacity: up * (1 - gone(time, until)), move: at(0, lift * (1 - up)) };
}

export function pop(time: number, from: number, until = Infinity, long = 0.42): Part {
  const grown = spring(span(time, from, from + long));
  return { opacity: span(time, from, from + 0.14) * (1 - gone(time, until)), move: `scale(${round(0.5 + 0.5 * grown, 1000)})` };
}

export const shown = (time: number, from: number, until = Infinity): Part => ({ opacity: soft(span(time, from, from + 0.2)) * (1 - gone(time, until)) });

export function Words({ x, y, width, name, tone = "", children }: { x: number; y: number; width?: number; name?: string; tone?: string; children: ReactNode }): ReactNode {
  return (
    <Spot className={`sc-t-words ${tone}`} name={name} box={{ x, y, ...(width !== undefined && { width }) }}>
      {children}
    </Spot>
  );
}

export function Group({ box, name, className = "", children }: { box: Partial<Box>; name?: string; className?: string; children?: ReactNode }): ReactNode {
  return (
    <Spot className={`sc-t-group ${className}`} name={name} box={box}>
      {children}
    </Spot>
  );
}

export function Line({ box, name, className = "", children }: { box: Partial<Box>; name?: string; className?: string; children?: ReactNode }): ReactNode {
  return (
    <Spot className={`sc-t-line ${className}`} name={name} box={box}>
      {children}
    </Spot>
  );
}

export function Big({ who, size }: { who: Who; size: number }): ReactNode {
  return (
    <span className={who === "max" ? "sc-face sc-person" : "sc-face"} style={place({ width: size, height: size })}>
      {who === "max" ? "M" : <AgentGlyph agent={who === "builder" ? "claude" : "codex"} size={Math.round(size * 0.6)} />}
    </span>
  );
}

export function Spin({ name, x, y, size }: { name: string; x: number; y: number; size: number }): ReactNode {
  return (
    <svg className="sc-turn" data-n={name} style={place({ x: x - size / 2, y: y - size / 2 })} width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={size / 2 - 1.5} pathLength="1" />
    </svg>
  );
}

const counted = (name: string, before: number | string, after: number | string): ReactNode => (
  <>
    <span data-n={`${name}.before`}>{before}</span>
    <span className="sc-t-after" data-n={`${name}.after`}>
      {after}
    </span>
  </>
);

export function countedParts(name: string, changed: number): Record<string, Part> {
  return { [`${name}.before`]: { opacity: relay(changed).out }, [`${name}.after`]: { opacity: relay(changed).in } };
}

export function TeamSide({ active, agent = "none", squad, skills = 0, online = "1 online" }: { active: "agents" | "squads" | "skills" | "apps" | "machines"; agent?: "none" | "made" | "both"; squad?: boolean; skills?: number | "grows"; online?: string | "grows" }): ReactNode {
  const listTop = SIDE.top + 89.5;
  const agents = agent === "both" ? 2 : agent === "made" ? 1 : 0;
  const listed = Math.max(1, (agent === "made" ? 1 : agents) + (squad === true ? 1 : 0));
  const resourcesHead = listTop + (listed - 1) * SIDE.step + SIDE.row + SIDE.gap;
  const row = (index: number, name: "members" | "skills" | "apps" | "machines" | "analytics", icon: ReactNode, words: string, end?: ReactNode): ReactNode => (
    <SideRow y={resourcesHead + 20 + index * SIDE.step} name={`side.${name}`} icon={icon} words={words} end={end} chosen={active === name} />
  );
  return (
    <SidePanel title="Team">
      <SideStrip y={SIDE.top + 55.5} />
      {agent === "made" && <SideRow y={listTop} icon={<Face who="ada" />} words="Ada" />}
      {agent === "made" && <SideRow y={listTop + SIDE.step} name="side.made" icon={<Face who="builder" />} words="Builder" />}
      {agent === "both" && (
        <>
          <SideRow y={listTop} icon={<Face who="ada" />} words="Ada" />
          <SideRow y={listTop + SIDE.step} icon={<Face who="builder" />} words="Builder" />
        </>
      )}
      {squad === true && <SideRow y={listTop + agents * SIDE.step} name="side.squad" icon={<span className="sc-side-squad"><Users size={10} /></span>} words="Launch crew" />}
      {agent === "none" && squad !== true && <SideNote y={listTop} words="Nothing here yet…" />}
      <div className="sc-t-layer" data-n="side.rest">
      <SideHead y={resourcesHead} title="Resources" add={false} />
      {row(0, "members", <Users size={16} />, "Members", 1)}
      {row(1, "skills", <Sparkles size={16} />, "Skills", skills === "grows" ? counted("side.count", 2, 3) : skills)}
      {row(2, "apps", <Blocks size={16} />, "Apps")}
      {row(3, "machines", <Monitor size={16} />, "Machines", online === "grows" ? counted("side.online", "0 online", "1 online") : online)}
      {row(4, "analytics", <BarChart3 size={16} />, "Analytics")}
      </div>
    </SidePanel>
  );
}

const SECTIONS = ["Settings", "Instructions", "Skills", "Tools", "Environment", "Arguments", "Access", "Messengers", "Runs"] as const;

export function AgentPage({ section, shown = SECTIONS.length }: { section: (typeof SECTIONS)[number]; shown?: number }): ReactNode {
  return (
    <>
      <Words x={268} y={40}>
        <ChevronLeft size={16} />
        <span className="sc-t-muted">Agents</span>
        <ChevronRight size={14} />
        <span className="sc-t-strong">Builder</span>
      </Words>
      {SECTIONS.slice(0, shown).map((one, index) => (
        <Spot key={one} className={one === section ? "sc-g-nav sc-g-on" : "sc-g-nav"} box={{ x: 281, y: 106 + index * 40, width: 96, height: 28 }}>
          {one}
        </Spot>
      ))}
    </>
  );
}

export function Field({ box, label, name, children }: { box: Partial<Box>; label: ReactNode; name?: string; children?: ReactNode }): ReactNode {
  return (
    <Spot className="sc-g-row" name={name} box={box}>
      <span>{label}</span>
      <span className="sc-g-value">{children}</span>
    </Spot>
  );
}

export function Flip({ x, y, name }: { x: number; y: number; name?: string }): ReactNode {
  return (
    <Spot className={name === undefined ? "sc-g-switch sc-g-still" : "sc-g-switch"} box={{ x, y, width: 34, height: 20 }}>
      <span className="sc-g-track" data-n={name === undefined ? undefined : `${name}.track`} />
      <span className="sc-g-knob" data-n={name === undefined ? undefined : `${name}.knob`} />
    </Spot>
  );
}
