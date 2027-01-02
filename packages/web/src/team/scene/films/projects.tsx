import { Bot, Box, ChevronDown, ClipboardList, Ellipsis, GitBranch, Plus, SignalHigh, SignalMedium, User, Users, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { StatusMark } from "../../parts";
import { Act, Button, Face, place, Spot, Typed, Window } from "../parts/pieces";
import { SideHead, SidePanel, SideRow } from "../parts/side";
import type { Film } from "../Scene";
import { Words } from "../team/kit";
import { CREATE, frameAt, LENGTH, NAME, SHEET, stillFrame } from "./projects.data";
import "./projects.css";

const HEADS = [["Status", 452], ["Priority", 568], ["Lead", 680], ["Progress", 780]] as const;
const CHIPS = [["Repositories", GitBranch], ["Planned", null], ["Priority", SignalMedium], ["Default", Workflow], ["Access: Everyone", Users]] as const;

function Side(): ReactNode {
  return (
    <div className="sc-pj-layer" data-n="pj.side">
      <SidePanel title="Work">
        <SideHead y={76} title="Views" />
        <SideRow y={96} icon={<ClipboardList size={16} />} words="All tasks" />
        <SideRow y={126} icon={<User size={16} />} words="My tasks" />
        <SideRow y={156} icon={<Bot size={16} />} words="Working now" />
        <SideHead y={196} title="Projects" />
        <SideRow y={216} icon={<Box size={16} />} words="Web app" />
      </SidePanel>
    </div>
  );
}

function List(): ReactNode {
  return (
    <>
      <div className="sc-pj-layer" data-n="pj.left">
        <Words x={268} y={37} tone="sc-t-strong">Projects</Words>
        <div className="sc-pj-tabs" style={place({ x: 268, y: 78 })}>
          <span className="sc-tab sc-tab-on">Active <i>1</i></span>
          <span className="sc-tab">Closed <i>0</i></span>
          <span className="sc-tab">Archived <i>0</i></span>
        </div>
        <Words x={268} y={127} tone="sc-t-faint">Name</Words>
        <Words x={268} y={180}>
          <Box size={16} />
          <span className="sc-t-strong">Web app</span>
        </Words>
      </div>
      <div className="sc-pj-layer" data-n="pj.list">
        <Spot className="sc-pj-sign" box={{ x: 836, y: 31, width: 32, height: 32 }}>
          <Ellipsis size={16} />
        </Spot>
        <Spot className="sc-pj-sign" box={{ x: 872, y: 31, width: 32, height: 32 }}>
          <Act name="pj.add">
            <Plus size={18} />
          </Act>
        </Spot>
        {HEADS.map(([words, x]) => (
          <Words key={words} x={x} y={127} tone="sc-t-faint">{words}</Words>
        ))}
        <Spot className="sc-pj-rule" box={{ x: 268, y: 162, width: 636, height: 1 }} />
        <Words x={452} y={180}>
          <StatusMark status="in_progress" size={12} />
          In progress
        </Words>
        <Words x={568} y={180}>
          <SignalHigh size={16} />
          High
        </Words>
        <Words x={680} y={180}>
          <Face who="max" />
          Max
        </Words>
        <Words x={780} y={180}>
          <span className="sc-pj-ring" />
          2 of 7
        </Words>
        <Spot className="sc-pj-rule" box={{ x: 268, y: 216, width: 636, height: 1 }} />
      </div>
    </>
  );
}

function Form(): ReactNode {
  return (
    <Window name="pj.sheet" size={SHEET} title="New project">
      <span className="sc-name-icon">
        <Box size={18} />
      </span>
      <Typed name="pj.name" text={NAME} hint="Project name" x={42} y={46} />
      <span className="sc-note-line">Add a description…</span>
      <span className="sc-chips sc-new-chips">
        {CHIPS.map(([words, Mark]) => (
          <span key={words} className="sc-chip">
            {Mark !== null && <Mark size={12} />}
            {words}
            <ChevronDown size={10} />
          </span>
        ))}
        <span className="sc-chip">
          <Ellipsis size={12} />
        </span>
      </span>
      <Button name="pj.create" box={CREATE} words="Create project" />
    </Window>
  );
}

function Made(): ReactNode {
  return (
    <div className="sc-pj-page" data-n="page">
      <div className="sc-pj-in" data-n="page.in">
        <Words x={272} y={37}>
          <Box size={16} />
          <span className="sc-t-strong">{NAME}</span>
        </Words>
        <span className="sc-tab sc-tab-on sc-pj-tab" style={place({ x: 376, y: 31 })}>Overview</span>
        <span className="sc-tab sc-pj-tab" style={place({ x: 462, y: 31 })}>Tasks <i>0</i></span>
        <span className="sc-tab sc-pj-tab" style={place({ x: 536, y: 31 })}>Activity</span>
        <Spot className="sc-pj-rule" box={{ x: 260, y: 66, width: 640, height: 1 }} />
        <Words x={288} y={86} tone="sc-t-head">
          <Box size={20} />
          {NAME}
        </Words>
        <Words x={288} y={122} tone="sc-t-faint">Add a description…</Words>
        <Words x={288} y={166}>
          <span className="sc-t-strong">Tasks</span>
        </Words>
        <Words x={288} y={196}>New task</Words>
        <Spot className="sc-pj-rule" box={{ x: 288, y: 224, width: 496, height: 1 }} />
        <Words x={288} y={234}>Add existing tasks…</Words>
      </div>
    </div>
  );
}

function World(): ReactNode {
  return (
    <>
      <Side />
      <List />
      <div className="sc-scrim" data-n="scrim" />
      <Form />
      <Made />
    </>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
