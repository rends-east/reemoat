import { AlarmClock, Bug, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, GitPullRequest, Moon, Newspaper, Plus, Repeat, Search, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { Act, Button, Face, place, Spot, Typed, Window, type Who } from "../parts/pieces";
import { SideHead, SidePanel, SideRow } from "../parts/side";
import type { Film } from "../Scene";
import { Words } from "../team/kit";
import { AMOUNT, ARC, frameAt, HOURS, LENGTH, MENU, NOTE, SAVE, SHEET, SKY, stillFrame, TODO } from "./wakeups.data";
import "./paper.css";
import "./wakeups.css";

const COLUMNS = [{ name: "Agent", x: 572 }, { name: "Waits for", x: 660 }, { name: "On", x: 840 }] as const;

function Side(): ReactNode {
  return (
    <SidePanel title="Autopilots">
      <SideRow y={76} icon={<Repeat size={16} />} words="All autopilots" end={0} />
      <SideRow y={106} icon={<AlarmClock size={16} />} words="Wake-ups" chosen />
      <SideHead y={146} title="From a template" add={false} />
      <SideRow y={166} icon={<Newspaper size={16} />} words="Daily news digest" />
      <SideRow y={196} icon={<GitPullRequest size={16} />} words="Pull request reminder" />
      <SideRow y={226} icon={<Bug size={16} />} words="Bug triage" />
    </SidePanel>
  );
}

function Switch({ y }: { y: number }): ReactNode {
  return (
    <div className="sc-wake-switch" style={place({ x: 840, y })}>
      <div className="sc-wake-switch-on" />
      <i />
    </div>
  );
}

function Rule({ y, who, name, when, children }: { y: number; who: Who; name: string; when: string; children: ReactNode }): ReactNode {
  return (
    <>
      <Words x={572} y={y + 16}>
        <Face who={who} />
        {name}
      </Words>
      <Words x={660} y={y + 16} width={172} tone="sc-melt">{when}</Words>
      {children}
      <Spot className="sc-wake-rule" box={{ x: 268, y: y + 52, width: 636, height: 1 }} />
    </>
  );
}

function List(): ReactNode {
  return (
    <div className="sc-wake-layer" data-n="wk.list">
      <div className="sc-p-row sc-wake-tabs" data-n="wk.tabs" style={place({ x: 268, y: 78 })}>
        <span className="sc-tab sc-tab-on">All</span>
        <span className="sc-tab">Active</span>
        <span className="sc-tab">Paused</span>
        <span className="sc-tab">Ended</span>
      </div>
      <div className="sc-p-row sc-wake-filters" style={place({ x: 488, y: 84, width: 416 })}>
        {["Any agent", "Any kind", "Set by anybody"].map((words) => (
          <span key={words} className="sc-chip">
            {words}
            <ChevronDown size={10} />
          </span>
        ))}
        <span className="sc-wake-find" data-n="wk.find">
          <Search size={12} />
          <span className="sc-melt">Find in instructions</span>
        </span>
      </div>
      <Words x={268} y={127} tone="sc-t-faint" name="wk.taskhead">Task</Words>
      {COLUMNS.map((one) => (
        <Words key={one.name} x={one.x} y={127} tone="sc-t-faint">{one.name}</Words>
      ))}
      <Spot className="sc-wake-rule" box={{ x: 268, y: 162, width: 636, height: 1 }} />
      <Words x={268} y={178} width={280} tone="sc-melt sc-t-strong" name="wk.task9">WEB-9 Nightly report</Words>
      <Rule y={162} who="ada" name="Ada" when="Weekdays at 09:00">
        <Switch y={177} />
      </Rule>
      <div className="sc-wake-layer" data-n="wk.row">
        <Words x={268} y={231} width={280} tone="sc-melt sc-t-strong">WEB-12 Release notes</Words>
        <Rule y={215} who="builder" name="Builder" when="Once, Sat, Jan 2, 10:00">
          <Switch y={230} />
        </Rule>
      </div>
      <div className="sc-wake-layer" data-n="wk.below">
        <Words x={268} y={233} tone="">When subtasks are done</Words>
        <Switch y={232} />
        <Spot className="sc-wake-rule" box={{ x: 268, y: 263, width: 636, height: 1 }} />
        <Words x={268} y={273}>Edit instruction</Words>
        <Spot className="sc-wake-go" box={{ x: 886, y: 275 }}>
          <ChevronRight size={16} />
        </Spot>
      </div>
    </div>
  );
}

function Sky(): ReactNode {
  return (
    <div className="sc-wake-sky" data-n="sky">
      <div className="sc-wake-in" data-n="sky.in">
        <svg className="sc-p sc-wake-arc" style={place({ x: 0, y: 0 })} width="920" height="480" viewBox="0 0 920 480">
          <path d={ARC} />
        </svg>
        <div className="sc-p-rule" style={place({ x: SKY.left - 40, y: SKY.base, width: SKY.right - SKY.left + 80 })} />
        <span className="sc-p sc-p-hidden sc-wake-moon" data-n="moon">
          <Moon size={40} />
        </span>
        <span className="sc-p sc-p-hidden sc-wake-sun" data-n="sun">
          <Sun size={44} />
        </span>
        <div className="sc-wake-date" style={place({ x: 444, y: 220, width: 180, height: 34 })}>
          {HOURS.map((hour, index) => (
            <span key={hour} data-n={`hour${index}`}>{hour}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Task(): ReactNode {
  return (
    <div className="sc-wake-task" data-n="wk.task">
      <div className="sc-wake-in" data-n="wk.task.in">
        <Spot className="sc-wake-back" box={{ x: 266, y: 31, width: 32, height: 32 }}>
          <ChevronLeft size={16} />
        </Spot>
        <Words x={304} y={37}>
          <span className="sc-t-muted">Web app /</span>
          <span className="sc-t-muted">WEB-12</span>
        </Words>
        <Words x={280} y={74} tone="sc-t-head">Release notes</Words>
        <Words x={280} y={106} tone="sc-t-faint">Add a description…</Words>
        <Words x={280} y={144}>
          <span className="sc-t-strong">Activity</span>
        </Words>
        <span className="sc-tab sc-tab-on sc-wake-tab" style={place({ x: 356, y: 136 })}>All</span>
        <span className="sc-tab sc-wake-tab" style={place({ x: 392, y: 136 })}>Comments</span>
        <span className="sc-tab sc-wake-tab" style={place({ x: 478, y: 136 })}>Events</span>
        <div className="sc-wake-comment" data-n="wk.comment" style={place({ x: 280, y: 187, width: 500, height: 64 })}>
          <Spot box={{ x: 12, y: 10 }} className="sc-wake-who">
            <Face who="builder" />
            <span className="sc-t-strong">Builder</span>
            <span className="sc-t-faint">now</span>
          </Spot>
          <Spot box={{ x: 12, y: 36 }} className="sc-wake-words">The release notes are published.</Spot>
        </div>
      </div>
    </div>
  );
}

function Field({ y, label }: { y: number; label: string }): ReactNode {
  return <span className="sc-wake-label" style={place({ x: 16, y })}>{label}</span>;
}

function Form(): ReactNode {
  return (
    <Window name="wk.sheet" size={SHEET} title="New wake-up">
      <span className="sc-wake-label" data-n="wk.wake" style={place({ x: 16, y: 52 })}>Wake</span>
      <span className="sc-wake-value" data-n="wk.who" style={place({ x: 280, y: 52, width: 200 })}>
        <Face who="builder" />
        Builder
        <ChevronsUpDown size={14} />
      </span>
      <span className="sc-wake-label sc-t-strong" style={place({ x: 16, y: 80 })}>To do</span>
      <span className="sc-wake-field sc-wake-whole" style={place(TODO)}>
        <Typed name="wk.note" text={NOTE} hint="What to do…" x={0} y={0} />
      </span>
      <Field y={132} label="When" />
      <span className="sc-wake-value" style={place({ x: 280, y: 132, width: 200 })}>
        After a while
        <ChevronsUpDown size={14} />
      </span>
      <Field y={AMOUNT.y} label="In" />
      <span className="sc-wake-field sc-wake-amount" style={place(AMOUNT)}>
        <span className="sc-wake-hint" data-n="wk.in.hint">How many…</span>
        {Array.from({ length: "16".length + 1 }, (_, count) => (
          <span key={count} className="sc-wake-word" data-n={`wk.in.word${count}`}>
            {"16".slice(0, count)}
            <i className="sc-wake-bar" data-n={`wk.in.bar${count}`} />
          </span>
        ))}
      </span>
      <Field y={209} label="Unit" />
      <span className="sc-wake-value" style={place({ x: 280, y: 209, width: 200 })}>
        Hours
        <ChevronsUpDown size={14} />
      </span>
      <Button name="wk.save" box={SAVE} words="Save" />
    </Window>
  );
}

function World(): ReactNode {
  return (
    <>
      <div className="sc-wake-layer" data-n="wk.side">
        <Side />
      </div>
      <div className="sc-wake-layer" data-n="wk.head">
        <Words x={268} y={37} tone="sc-t-strong">Wake-ups</Words>
      </div>
      <Spot className="sc-wake-plus" name="wk.plus" box={{ x: 872, y: 31, width: 32, height: 32 }}>
        <Act name="wk.add">
          <Plus size={18} />
        </Act>
      </Spot>
      <List />
      <div className="sc-menu" data-n="wk.menu" style={place(MENU)}>
        <div className="sc-wake-search">
          <Search size={14} />
          Search
        </div>
        {["WEB-12 Release notes", "WEB-13 Fix the relay", "WEB-14 Voice input"].map((words, index) => (
          <div key={words} className="sc-row">
            {index === 0 && <div className="sc-wash" data-n="row.wk.task" />}
            <span>{words}</span>
          </div>
        ))}
      </div>
      <div className="sc-scrim" data-n="scrim" />
      <Form />
      <div data-n="page">
        <Task />
      </div>
      <Sky />
    </>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
