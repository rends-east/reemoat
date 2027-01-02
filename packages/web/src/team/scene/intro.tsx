import { AlarmClock, BookOpen, Check, Ellipsis, FileText, ListFilter, Lock, Plug, Plus, Search, SlidersHorizontal, Users, Webhook } from "lucide-react";
import type { ReactNode } from "react";
import { AgentGlyph } from "../../ui/AgentIcons";
import { Act, Face, place, type Who } from "./parts/pieces";

function Word({ x, y, is = "", children }: { x: number; y: number; is?: string; children: ReactNode }): ReactNode {
  return (
    <span className={`sc-i ${is}`} style={place({ x, y: y - 10 })}>
      {children}
    </span>
  );
}

function Rule({ x, y, width }: { x: number; y: number; width: number }): ReactNode {
  return <div className="sc-i-rule" style={place({ x, y, width })} />;
}

function Sign({ x, press = false, children }: { x: number; press?: boolean; children: ReactNode }): ReactNode {
  return (
    <span className="sc-i-sign" data-n={press ? "intro.sign" : undefined} style={place({ x: x - 16, y: 30 })}>
      <Act>{children}</Act>
    </span>
  );
}

function Mini({ x, y, size, who }: { x: number; y: number; size: number; who: Who }): ReactNode {
  return (
    <span className="sc-i-face" style={place({ x, y: y - size / 2, width: size, height: size })}>
      <Face who={who} />
    </span>
  );
}

const Left = ({ children }: { children: ReactNode }): ReactNode => (
  <div className="sc-i-layer" data-n="intro.left">
    {children}
  </div>
);

const Title = ({ x, children }: { x: number; children: string }): ReactNode => (
  <Word x={x} y={46} is="sc-i-title">
    {children}
  </Word>
);

export function DocsIntro(): ReactNode {
  const rows = [
    { y: 141, title: "How we release", place: <Users size={16} />, where: "Workspace / Guides", who: "max", name: "Max", when: "1d ago" },
    { y: 187, title: "Running a home server", place: <Lock size={16} />, where: "Only me", who: "ada", name: "Ada", when: "2d ago" },
  ] as const;
  return (
    <>
      <Sign x={852}><SlidersHorizontal size={16} /></Sign>
      <Sign x={888} press><Plus size={16} /></Sign>
      <Rule x={0} y={70} width={920} />
      <Word x={568} y={93} is="sc-i-th">Edited by</Word>
      <Word x={744} y={93} is="sc-i-th">Edited</Word>
      <Rule x={16} y={118} width={888} />
      {rows.map((row) => (
        <div key={row.y} className="sc-i-layer">
          <Mini x={568} y={row.y} size={20} who={row.who} />
          <Word x={596} y={row.y} is="sc-i-muted">{row.name}</Word>
          <Word x={744} y={row.y} is="sc-i-muted">{row.when}</Word>
          <Rule x={16} y={row.y + 23} width={888} />
        </div>
      ))}
      <Left>
        <Title x={20}>All documents</Title>
        <Word x={20} y={93} is="sc-i-th">Name</Word>
        <Word x={392} y={93} is="sc-i-th">Where</Word>
        {rows.map((row) => (
          <div key={row.y} className="sc-i-layer">
            <span className="sc-i-mark" style={place({ x: 392, y: row.y - 8 })}>{row.place}</span>
            <Word x={416} y={row.y} is="sc-i-muted">{row.where}</Word>
            <span className="sc-i-mark" style={place({ x: 20, y: row.y - 8 })}><FileText size={16} /></span>
            <Word x={44} y={row.y} is="sc-i-strong">{row.title}</Word>
          </div>
        ))}
      </Left>
    </>
  );
}

export function AutopilotsIntro(): ReactNode {
  const rows = [
    { y: 185, title: "Site health", icon: <AlarmClock size={14} />, trigger: "Every day at 07:00", last: "1h ago", next: "in 5 h" },
    { y: 231, title: "Look into alerts", icon: <Webhook size={14} />, trigger: "Webhook", last: "3h ago", next: "" },
  ];
  return (
    <>
      <Sign x={816}><ListFilter size={16} /></Sign>
      <Sign x={852}><SlidersHorizontal size={16} /></Sign>
      <Sign x={888} press><Plus size={16} /></Sign>
      <Rule x={0} y={70} width={920} />
      <Word x={440} y={137} is="sc-i-th">Trigger</Word>
      <Word x={648} y={137} is="sc-i-th">Last run</Word>
      <Word x={768} y={137} is="sc-i-th">Next run</Word>
      <Rule x={16} y={162} width={888} />
      {rows.map((row) => (
        <div key={row.y} className="sc-i-layer">
          <span className="sc-i-mark" style={place({ x: 440, y: row.y - 7 })}>{row.icon}</span>
          <Word x={462} y={row.y} is="sc-i-muted">{row.trigger}</Word>
          <span className="sc-i-mark" style={place({ x: 648, y: row.y - 7 })}><Check size={14} /></span>
          <Word x={670} y={row.y}>{row.last}</Word>
          <Word x={768} y={row.y} is="sc-i-muted">{row.next}</Word>
          <Rule x={16} y={row.y + 23} width={888} />
        </div>
      ))}
      <Left>
        <Title x={20}>Autopilots</Title>
        <Word x={20} y={96} is="sc-i-tab sc-i-on">All <small>2</small></Word>
        <Word x={72} y={96} is="sc-i-tab">Active <small>2</small></Word>
        <Word x={147} y={96} is="sc-i-tab">Paused <small>0</small></Word>
        <Word x={20} y={137} is="sc-i-th">Name</Word>
        <Word x={328} y={137} is="sc-i-th">Assignee</Word>
        {rows.map((row) => (
          <div key={row.y} className="sc-i-layer">
            <Word x={20} y={row.y} is="sc-i-strong">{row.title}</Word>
            <Word x={328} y={row.y} is="sc-i-muted">Ada</Word>
          </div>
        ))}
      </Left>
    </>
  );
}

export function AgentsIntro(): ReactNode {
  return (
    <>
      <Sign x={888} press><Plus size={20} /></Sign>
      <Rule x={248} y={70} width={672} />
      <Word x={504} y={137} is="sc-i-th">State</Word>
      <Word x={608} y={137} is="sc-i-th">Runtime</Word>
      <Word x={760} y={137} is="sc-i-th">Machine</Word>
      <Rule x={265} y={162} width={639} />
      <Word x={504} y={194} is="sc-i-muted">Working</Word>
      <span className="sc-i-dot" style={place({ x: 566, y: 191 })} />
      <span className="sc-i-mark" style={place({ x: 608, y: 186 })}><AgentGlyph agent="codex" size={16} /></span>
      <Word x={630} y={194} is="sc-i-muted">Codex</Word>
      <Word x={760} y={194} is="sc-i-muted">studio</Word>
      <Rule x={265} y={227} width={639} />
      <Left>
        <Title x={269}>Agents</Title>
        <Word x={269} y={96} is="sc-i-tab sc-i-on">All</Word>
        <Word x={309} y={96} is="sc-i-tab">Mine</Word>
        <Word x={269} y={137} is="sc-i-th">Agent</Word>
        <Mini x={269} y={194} size={28} who="ada" />
        <Word x={305} y={184} is="sc-i-strong">Ada</Word>
        <Word x={305} y={204} is="sc-i-small">Reviews diffs.</Word>
      </Left>
    </>
  );
}

export function SkillsIntro(): ReactNode {
  const rows = [
    { y: 207, title: "Careful review", said: "Read a diff for what breaks.", from: "Written here" },
    { y: 272, title: "House voice", said: "How we write outside.", from: "From GitHub" },
  ];
  return (
    <>
      <Sign x={852} press><Plus size={16} /></Sign>
      <Sign x={888}><Ellipsis size={16} /></Sign>
      <Rule x={248} y={70} width={672} />
      <Word x={560} y={158} is="sc-i-th">Who sees it</Word>
      <Word x={780} y={158} is="sc-i-th">From</Word>
      <Rule x={265} y={176} width={639} />
      {rows.map((row) => (
        <div key={row.y} className="sc-i-layer">
          <Word x={560} y={row.y} is="sc-i-muted">Everybody</Word>
          <Word x={780} y={row.y} is="sc-i-muted">{row.from}</Word>
          <Rule x={265} y={row.y + 33} width={639} />
        </div>
      ))}
      <Left>
        <Title x={269}>Skills</Title>
        <div className="sc-i-find" style={place({ x: 273, y: 94, width: 623 })}>
          <Search size={16} />
          Search skills…
        </div>
        <Word x={269} y={158} is="sc-i-th">Skill</Word>
        {rows.map((row) => (
          <div key={row.y} className="sc-i-layer">
            <span className="sc-i-mark" style={place({ x: 269, y: row.y - 8 })}><BookOpen size={16} /></span>
            <Word x={293} y={row.y - 10} is="sc-i-strong">{row.title}</Word>
            <Word x={293} y={row.y + 10} is="sc-i-small">{row.said}</Word>
          </div>
        ))}
      </Left>
    </>
  );
}

export function AppsIntro(): ReactNode {
  return (
    <>
      <Sign x={888} press><Plus size={16} /></Sign>
      <Rule x={248} y={70} width={672} />
      <Word x={656} y={93} is="sc-i-th">State</Word>
      <Rule x={265} y={118} width={639} />
      {[141, 187].map((y) => (
        <div key={y} className="sc-i-layer">
          <Word x={656} y={y} is="sc-i-muted">Connected</Word>
          <Rule x={265} y={y + 23} width={639} />
        </div>
      ))}
      <Left>
        <Title x={269}>Apps</Title>
        <Word x={269} y={93} is="sc-i-th">App</Word>
        {["issues", "calendar"].map((name, index) => (
          <div key={name} className="sc-i-layer">
            <span className="sc-i-mark" style={place({ x: 269, y: 133 + index * 46 })}><Plug size={16} /></span>
            <Word x={293} y={141 + index * 46} is="sc-i-strong">{name}</Word>
          </div>
        ))}
      </Left>
    </>
  );
}
