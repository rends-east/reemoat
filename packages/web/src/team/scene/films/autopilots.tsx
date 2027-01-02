import { ChevronRight, ChevronsUpDown, MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Face, Spot, Typed, place } from "../parts/pieces";
import { begun } from "../begun";
import { AutopilotsIntro } from "../intro";
import type { Film } from "../Scene";
import { Field, Words } from "../team/kit";
import { ASSIGNEE, CREATE, DOWN, frameAt, GOAL, HOURS, LENGTH, MENU, MINUTES, NAME, POPOVER, stillFrame } from "./autopilots.data";
import "./autopilots.css";

function Swap({ name, was, now }: { name: string; was: string; now: string }): ReactNode {
  return (
    <span className="sc-auto-swap">
      <span data-n={`was.${name}`}>{was}</span>
      <span data-n={`now.${name}`}>{now}</span>
    </span>
  );
}

function Item({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <div className="sc-t-layer" data-n={`i.${name}`}>
      {children}
    </div>
  );
}

function Row({ y, name, label, children }: { y: number; name: string; label: string; children?: ReactNode }): ReactNode {
  return (
    <Item name={name}>
      <div className={name === "project" || name === "advanced" ? "sc-auto-last" : undefined}>
          <Field box={{ x: 358, y: y - 22, width: 420, height: 44 }} label={label}>
          {children}
        </Field>
      </div>
    </Item>
  );
}

function Picks({ children }: { children: ReactNode }): ReactNode {
  return (
    <span className="sc-auto-value">
      {children}
      <ChevronsUpDown size={13} />
    </span>
  );
}

function Heading({ c, name, children }: { c: number; name: string; children: string }): ReactNode {
  return (
    <Item name={name}>
      <Words x={358} y={c - 10} tone="sc-auto-sub">
        {children}
      </Words>
    </Item>
  );
}

function HeadLine(): ReactNode {
  return <div className="sc-auto-line" style={place({ x: 298, y: 56, width: 540, height: 1 })} />;
}

function Form(): ReactNode {
  return (
    <div className="sc-t-layer" data-n="form">
      <Item name="head">
        <div className="sc-auto-head" style={place({ x: 318, y: 23 })}>
          <span data-n="head.words">New autopilot</span>
        </div>
        <HeadLine />
      </Item>
      <Item name="name">
        <Spot className="sc-auto-name" name="name.press" box={{ x: 358, y: 86, width: 420, height: 29 }}>
          <Typed name="name" text={NAME} hint="Name this autopilot…" x={0} y={0} />
        </Spot>
      </Item>
      <Heading c={136} name="runbook">Runbook</Heading>
      <div className="sc-auto-frame" style={place({ x: 358, y: 153, width: 420, height: 210 })} />
      <Item name="goal">
        <Words x={375} y={170} tone="sc-auto-book">Goal</Words>
      </Item>
      <Item name="typed">
        <Spot className="sc-auto-goal" name="goal.press" box={{ x: 375, y: 194, width: 390, height: 26 }}>
          <Typed name="goal" text={GOAL} hint="" x={0} y={0} />
        </Spot>
      </Item>
      <Item name="context">
        <Words x={375} y={234} tone="sc-auto-book">Context</Words>
      </Item>
      <Item name="steps">
        <Words x={375} y={298} tone="sc-auto-book">Steps</Words>
      </Item>
      <Item name="one">
        <Words x={380} y={325} tone="sc-auto-step">1.</Words>
      </Item>
      <Heading c={417} name="taskh">Task</Heading>
      <Row y={ASSIGNEE.y + 22} name="assignee" label="Assignee">
        <span className="sc-auto-value" data-n="assignee.press">
          <span className="sc-auto-swap">
            <span data-n="who.none">Unassigned</span>
            <span data-n="who.builder" className="sc-auto-who">
              <Face who="builder" />
              Builder
            </span>
          </span>
          <ChevronsUpDown size={13} />
        </span>
      </Row>
      <Row y={502} name="mode" label="Mode">
        <Picks>Creates a task</Picks>
      </Row>
      <Row y={546} name="title" label="Task title">
        <span className="sc-auto-faint sc-auto-swap">
          <span data-n="title.same">Same as the name…</span>
          <span data-n="title.named">{NAME}</span>
        </span>
      </Row>
      <Row y={590} name="subs" label="Subscribers">
        <span className="sc-auto-value">
          Nobody
          <ChevronRight size={13} />
        </span>
      </Row>
      <Row y={634} name="project" label="Project">
        <Picks>No project</Picks>
      </Row>
      <Item name="whenh">
        <Words x={358} y={688} tone="sc-auto-sub">When it runs</Words>
      </Item>
      <Row y={739} name="trigger" label="Trigger">
        <Picks>Schedule</Picks>
      </Row>
      <Row y={783} name="runs" label="Runs">
        <Picks>At a time</Picks>
      </Row>
      <Row y={827} name="at" label="At">
        <span className="sc-auto-time" data-n="time.press">
          <Swap name="time" was="09:00" now="08:00" />
        </span>
      </Row>
      <Row y={871} name="days" label="Days">
        <Picks>Every day</Picks>
      </Row>
      <Row y={915} name="tz" label="Time zone">
        <Picks>London</Picks>
      </Row>
      <Row y={959} name="next" label="Next run">
        <span className="sc-auto-value">
          <Swap name="next" was="Sat, Jan 2, 09:00 · in 8 h" now="Sat, Jan 2, 08:00 · in 7 h" />
          <ChevronRight size={13} />
        </span>
      </Row>
      <Row y={1003} name="advanced" label="Advanced">
        <ChevronRight size={13} />
      </Row>
      <Item name="create">
        <Button name="create" box={CREATE} words="Create autopilot" />
      </Item>
      <div className="sc-auto-fade sc-auto-fade-top" data-n="fade.top" />
      <div className="sc-auto-fade sc-auto-fade-bottom" data-n="fade.bottom" />
      <div className="sc-menu sc-auto-menu" data-n="menu" style={place({ x: MENU.x, y: MENU.y, width: MENU.width })}>
        <div className="sc-row" data-n="pick.press">
          <div className="sc-wash" data-n="row.pick" />
          <Face who="builder" />
          <span>Builder</span>
        </div>
        <div className="sc-row">
          <Face who="ada" />
          <span>Ada</span>
        </div>
      </div>
      <div className="sc-auto-popover" data-n="popover" style={place(POPOVER)}>
        <div className="sc-auto-band" style={place({ x: 10, y: 45, width: POPOVER.width - 20, height: 30 })} />
        <div className="sc-auto-wheel" data-n="hour.press" style={place({ x: 14, y: 15, width: 60, height: 90 })}>
          <div data-n="wheel">
            {HOURS.map((one) => (
              <span key={one}>{one}</span>
            ))}
          </div>
        </div>
        <div className="sc-auto-wheel" style={place({ x: 86, y: 15, width: 60, height: 90 })}>
          <div>
            {MINUTES.map((one) => (
              <span key={one}>{one}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Made(): ReactNode {
  return (
    <div className="sc-t-layer sc-auto-hidden" data-n="page">
      <Item name="mhead">
        <Words x={318} y={23}>
          <span className="sc-t-strong">{NAME}</span>
        </Words>
        <Spot className="sc-auto-run" name="run.press" box={{ x: 622, y: 20, width: 84, height: 26 }}>
          Run now
        </Spot>
        <Spot className="sc-auto-edit" box={{ x: 711, y: 20, width: 46, height: 26 }}>
          Edit
        </Spot>
        <Words x={770} y={23}>
          <MoreHorizontal size={16} />
        </Words>
        <HeadLine />
      </Item>
      <Item name="mtitle">
        <Words x={358} y={84} tone="sc-auto-title">{NAME}</Words>
      </Item>
      <Item name="msentence">
        <Words x={358} y={115} tone="sc-t-muted">At 08:00 every day Builder gets a new task</Words>
      </Item>
      <Item name="mrunbook">
        <Words x={358} y={169} tone="sc-auto-sub">Runbook</Words>
        <div className="sc-auto-frame" style={place({ x: 358, y: 206, width: 420, height: 80 })} />
        <Words x={375} y={224} tone="sc-auto-book">Goal</Words>
        <Words x={375} y={250}>{GOAL}</Words>
      </Item>
      <Heading c={334} name="mtriggers">Triggers</Heading>
      <Item name="mschedule">
        <Spot className="sc-auto-stack" box={{ x: 358, y: 356, width: 420, height: 56 }}>
          <span className="sc-auto-kind">Schedule</span>
          <span className="sc-t-muted">Every day at 08:00</span>
          <span className="sc-t-faint sc-auto-next">Next Sat, Jan 2, 08:00, in 7 h</span>
        </Spot>
        <div className="sc-auto-rule" style={place({ x: 358, y: 420, width: 420 })} />
      </Item>
      <Item name="madd">
        <Words x={358} y={433} tone="sc-auto-sub">Add trigger</Words>
      </Item>
      <Heading c={496} name="mhistory">History</Heading>
      <Item name="mfired">
        <span className="sc-auto-never" data-n="never" style={place({ x: 358, y: 518 })}>It has not fired yet.</span>
        <Spot className="sc-auto-stack" name="fired" box={{ x: 358, y: 510, width: 420, height: 40 }}>
          <span className="sc-auto-kind">Task made</span>
          <span className="sc-t-muted">{NAME}</span>
          <span className="sc-auto-when">By hand · Sat, Jan 2, 01:14</span>
        </Spot>
      </Item>
    </div>
  );
}

function World(): ReactNode {
  return (
    <div className="sc-t-layer" style={place({ x: 0, y: DOWN })}>
      <Form />
      <Made />
    </div>
  );
}

const film: Film = begun({ length: LENGTH, frameAt, stillFrame, World }, { page: () => <AutopilotsIntro />, sign: [888, 46], skip: 0.6 });
export default film;
