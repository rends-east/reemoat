import { CircleCheckBig, CodeXml, FileText } from "lucide-react";
import type { ReactNode } from "react";
import { AgentGlyph } from "../../../ui/AgentIcons";
import { StatusMark } from "../../parts";
import { Bar, Tick, Turning, place } from "../parts/pieces";
import { rested } from "../parts/timeline";
import type { Film } from "../Scene";
import { CARDS, COLUMNS, frameAt, LENGTH, SIGNS, STEPS, stillFrame, TEAM, WORDS } from "./service.data";
import "./service.css";

const GLYPH = { builder: "claude", designer: "codex", tester: "kimi" } as const;
const NAME = { builder: "Builder", designer: "Designer", tester: "Tester" } as const;
const SIGN = { code: CodeXml, docs: FileText, tests: CircleCheckBig };

function World(): ReactNode {
  return (
    <>
      <Opening />
      <Meeting />
      <Working />
      <Board />
      <Faces />
      <Ending />
    </>
  );
}

function Opening(): ReactNode {
  return (
    <>
      {WORDS.map((line, row) => (
        <div key={line[0]} className="sc-v-line sc-v-big sc-v-hello" style={place({ x: 0, y: 150 + row * 44, width: 364 })}>
          {line.map((word, index) => (
            <span key={word} className="sc-v-word" data-n={`word${row * 2 + index}`}>{word}</span>
          ))}
        </div>
      ))}
      <i className="sc-v-ripple" data-n="ripple" />
      <i className="sc-v-dot" data-n="dot" />
    </>
  );
}

function Meeting(): ReactNode {
  return (
    <>
      <div className="sc-v-line sc-v-name" style={place({ x: 0, y: 202, width: 364 })}>
        <span data-n="name">Builder</span>
      </div>
      {SIGNS.map((sign) => {
        const Icon = SIGN[sign.key];
        return (
          <div key={sign.key} className="sc-v-sign" data-n={`sign.${sign.key}`}>
            <Icon size={32} />
          </div>
        );
      })}
    </>
  );
}

function Working(): ReactNode {
  return (
    <div className="sc-card sc-v-card sc-v-task" data-n="task" style={place({ x: 0, y: 0, width: 280, height: 218 })}>
      <span className="sc-v-line sc-v-title" style={place({ x: 0, y: 42, width: 280 })}>Fix the sign-in page</span>
      <Turning name="busy" x={92} y={93} />
      <span className="sc-v-live" data-n="busy.words" style={place({ x: 116, y: 81 })}>Working</span>
      {STEPS.map((step, index) => (
        <div key={step.key}>
          <Tick name={`step.${step.key}`} x={30} y={129 + index * 32} empty />
          <div data-n={`bar.${step.key}`}>
            <Bar x={56} y={123 + index * 32} width={step.width} height={12} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Board(): ReactNode {
  return (
    <>
      {(["todo", "done"] as const).map((key) => (
        <div key={key} className="sc-v-column" data-n={`col.${key}`} style={place({ x: COLUMNS[key], y: COLUMNS.top, width: COLUMNS.width, height: COLUMNS.height })}>
          <span>{key === "todo" ? "To do" : "Done"}</span>
        </div>
      ))}
      {TEAM.map((one) => (
        <span key={one.key} className="sc-v-who" data-n={`who.${one.key}`} style={place({ x: one.board - 45, y: 96, width: 90 })}>{NAME[one.key]}</span>
      ))}
      {TEAM.map((one) => (
        <svg key={one.key} className="sc-v-orbit" data-n={`orbit.${one.key}`} width="60" height="60" viewBox="0 0 60 60">
          <circle cx="30" cy="30" r="28" pathLength="1" />
        </svg>
      ))}
      {CARDS.map((card) => {
        const who = TEAM[card.who]!.key;
        return (
          <div key={card.key} className="sc-card sc-v-card sc-v-small" data-n={`card.${card.key}`} style={place({ x: 0, y: 0, width: 124, height: 28 })}>
            <span className={`sc-v-mini sc-v-${who}`} style={place({ x: 7, y: 3 })}>
              <AgentGlyph agent={GLYPH[who]} size={13} />
            </span>
            <Bar x={36} y={7} width={56} height={5} />
            <Bar x={36} y={16} width={38} height={5} />
            <span className="sc-v-mark" data-n={`todo.${card.key}`} style={place({ x: 101, y: 6 })}>
              <StatusMark status="todo" size={16} />
            </span>
            <span className="sc-v-mark" data-n={`done.${card.key}`} style={place({ x: 101, y: 6 })}>
              <StatusMark status="done" size={16} />
            </span>
          </div>
        );
      })}
    </>
  );
}

function Faces(): ReactNode {
  return (
    <>
      {TEAM.map((one) => (
        <span key={one.key} className={`sc-v-face sc-v-${one.key}`} data-n={`face.${one.key}`}>
          <AgentGlyph agent={GLYPH[one.key]} size={40} />
        </span>
      ))}
    </>
  );
}

function Ending(): ReactNode {
  return (
    <>
      <div className="sc-card sc-v-card sc-v-ready" data-n="ready" style={place({ x: 0, y: 0, width: 280, height: 112 })}>
        <i className="sc-v-pink" />
        <span className="sc-v-title" style={place({ x: 52, y: 23 })}>Ready for you</span>
        <span className="sc-v-sub" style={place({ x: 52, y: 64 })}>6 tasks done</span>
      </div>
      <div className="sc-v-line sc-v-big" data-n="slogan.one" style={place({ x: 0, y: 190, width: 364 })}>Start with one.</div>
      <div className="sc-v-line sc-v-big sc-v-blue" data-n="slogan.two" style={place({ x: 0, y: 236, width: 364 })}>Grow a team.</div>
    </>
  );
}

const film: Film = rested({ length: LENGTH, tall: true, frameAt, stillFrame, World }, 14.3, 1.8);
export default film;
