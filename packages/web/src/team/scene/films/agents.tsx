import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronsUpDown, Monitor, Pencil, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { AgentGlyph } from "../../../ui/AgentIcons";
import { Button, place, Spot, Typed } from "../parts/pieces";
import { begun } from "../begun";
import { AgentsIntro } from "../intro";
import type { Film } from "../Scene";
import { TeamSide, Words } from "../team/kit";
import { ABOUT, frameAt, LENGTH, NAME, NEXT, OFF, SPARK_COUNT, stillFrame } from "./agents.data";
import "./agents.css";

const RUNTIMES = [
  { id: "claude", name: "Claude Code", y: 210 },
  { id: "codex", name: "Codex", y: 255 },
] as const;

const SPARKS = ["sc-a-spark sc-a-spark0", "sc-a-spark sc-a-spark1", "sc-a-spark sc-a-spark2"] as const;

function Rule({ x = 344, y }: { x?: number; y: number }): ReactNode {
  return <div className="sc-a-rule" style={place({ x, y: y - 1, width: 899 - x, height: 1 })} />;
}

function Sign({ x, y, children }: { x: number; y: number; children: ReactNode }): ReactNode {
  return (
    <span className="sc-a-sign" style={place({ x, y })}>
      {children}
    </span>
  );
}

function Foot({ name, tone, words }: { name: string; tone?: "act"; words: string }): ReactNode {
  return (
    <>
      <div className="sc-a-foot" style={place({ x: 324, y: NEXT.y - 16, width: 595, height: 70 })} />
      <Button name={name} box={NEXT} words={words} {...(tone !== undefined && { tone })} />
    </>
  );
}

function Where(): ReactNode {
  return (
    <div className="sc-t-layer" data-n="one">
      <Words x={344} y={105} tone="sc-a-head">Where should it run?</Words>
      <Words x={344} y={146} tone="sc-t-strong">Machines</Words>
      <Sign x={344} y={180}><Monitor size={16} /></Sign>
      <Words x={376} y={178}>Mac mini</Words>
      <Words x={784} y={178} tone="sc-t-muted">Online</Words>
      {RUNTIMES.map((one, index) => (
        <Sign key={one.id} x={838 + index * 20} y={180}><AgentGlyph agent={one.id} size={16} /></Sign>
      ))}
      <Sign x={883} y={180}><ChevronDown size={16} /></Sign>
      <Rule y={210} />
      {RUNTIMES.map((one) => (
        <div key={one.id}>
          <Spot className="sc-a-row" name={one.id === "claude" ? "claude.press" : undefined} box={{ x: 344, y: one.y, width: 555, height: 45 }}>
            {one.id === "claude" && <span className="sc-wash" data-n="claude.hover" />}
          </Spot>
          <Sign x={376} y={one.y + 15}><AgentGlyph agent={one.id} size={16} /></Sign>
          <Words x={400} y={one.y + 12}>{one.name}</Words>
          <Rule x={376} y={one.y + 45} />
        </div>
      ))}
      <span className="sc-a-check" data-n="claude.dot" style={place({ x: 879, y: 223 })}>
        <Check size={12} strokeWidth={3} />
      </span>
      <Foot name="next" tone="act" words="Next" />
    </div>
  );
}

function About(): ReactNode {
  return (
    <div className="sc-t-layer sc-a-hidden" data-n="two">
      <Sign x={341} y={110}><ArrowLeft size={16} /></Sign>
      <Words x={362} y={106} tone="sc-a-head">Who is it?</Words>
      <Sign x={783} y={108}><Sparkles size={16} /></Sign>
      <Words x={803} y={106} tone="sc-a-link">Let AI write it</Words>
      <Words x={344} y={161}>Picture</Words>
      <Spot className="sc-a-picture" box={{ x: 859, y: 151, width: 40, height: 40 }}>🦊</Spot>
      <Spot className="sc-a-pen" box={{ x: 881, y: 173, width: 18, height: 18 }}>
        <Pencil size={10} />
      </Spot>
      <Rule y={195} />
      <Words x={344} y={207}>Name</Words>
      <span data-n="name.placeholder">
        <Words x={790} y={207} width={109} tone="sc-a-faint sc-a-end">Name this agent…</Words>
      </span>
      <Spot name="name.press" box={{ x: 760, y: 207, width: 86, height: 20 }} />
      <Spot className="sc-a-field" box={{ x: 856, y: 204, width: 43, height: 26 }}>
        <Typed name="name" text={NAME} hint="" x={0} y={0} />
      </Spot>
      <Rule y={239} />
      <Words x={344} y={251}>Description</Words>
      <span data-n="about.placeholder">
        <Words x={822} y={251} width={77} tone="sc-a-faint sc-a-end">What it is for</Words>
      </span>
      <Spot name="about.press" box={{ x: 640, y: 251, width: 104, height: 20 }} />
      <Spot className="sc-a-about" box={{ x: 754, y: 248, width: 145, height: 26 }}>
        <Typed name="about" text={ABOUT} hint="" x={0} y={0} />
      </Spot>
      <Foot name="create" words="Create agent" />
    </div>
  );
}

const NEXT_STEPS = [
  { label: "Give it a task", y: 218 },
  { label: "Chat with it", y: 262 },
  { label: "Mention it in a task", y: 306, choose: true },
  { label: "Add it to a squad", y: 350, choose: true },
];

function Ready(): ReactNode {
  return (
    <div className="sc-t-layer sc-a-hidden" data-n="three">
      <Words x={344} y={105} tone="sc-a-head">Builder is ready</Words>
      <Spot className="sc-a-ripple" name="alive.ripple" box={{ x: 344, y: 146, width: 56, height: 56 }} />
      <Spot className="sc-a-alive" name="alive" box={{ x: 344, y: 146, width: 56, height: 56 }}>
        🦊
      </Spot>
      {Array.from({ length: SPARK_COUNT }, (_, index) => (
        <Spot key={index} className={SPARKS[index % 3]} name={`spark${index}`} box={{ x: 369, y: 171 }} />
      ))}
      <Words x={416} y={164} name="ready.words">Runs on Claude Code on Mac mini</Words>
      <div className="sc-t-layer" data-n="ready.group">
        {NEXT_STEPS.map((one, index) => (
          <div key={one.label}>
            <Words x={344} y={one.y + 12}>{one.label}</Words>
            {one.choose === true ? (
              <>
                <Words x={835} y={one.y + 12}>Choose</Words>
                <Sign x={885} y={one.y + 15}><ChevronsUpDown size={14} /></Sign>
              </>
            ) : (
              <Sign x={883} y={one.y + 14}><ChevronRight size={16} /></Sign>
            )}
            {index < NEXT_STEPS.length - 1 && <Rule y={one.y + 44} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function World(): ReactNode {
  return (
    <>
      <div data-n="team.side">
        <TeamSide active="agents" agent="made" />
      </div>
      <div className="sc-t-layer sc-a-page" style={place(OFF)}>
        {[{ x: 344, name: "fill.first" }, { x: 624, name: "fill.second" }].map((one) => (
          <Spot key={one.name} className="sc-a-step" box={{ x: one.x, y: 81, width: 276, height: 4 }}>
            <span data-n={one.name}>
              <i data-n={`${one.name}.ink`} />
            </span>
          </Spot>
        ))}
        <Where />
        <About />
        <Ready />
      </div>
    </>
  );
}

const film: Film = begun({ length: LENGTH, frameAt, stillFrame, World }, { page: () => <AgentsIntro />, sign: [886, 46], skip: 0.6, width: 595, team: true });
export default film;
