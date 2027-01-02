import { Check, ChevronRight, ChevronsUpDown, History } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Spot, Typed, place } from "../parts/pieces";
import { begun } from "../begun";
import { SkillsIntro } from "../intro";
import type { Film } from "../Scene";
import { AgentPage, Field, Flip, TeamSide, Words } from "../team/kit";
import { CHOOSE, CREATE, frameAt, LENGTH, PICK, stillFrame, TEXT } from "./skills.data";
import "./skills.css";

const NAME = "Release notes";
const ABOUT = "Writes the notes for a release";

function Form(): ReactNode {
  return (
    <div className="sc-t-layer" data-n="form">
      <Words x={358} y={40} tone="sc-t-strong">New skill</Words>
      <Field box={{ x: 358, y: 82, width: 420, height: 36 }} label="Name">{NAME}</Field>
      <Field box={{ x: 358, y: 118, width: 420, height: 36 }} label="Description">{ABOUT}</Field>
      <Words x={358} y={160} tone="sc-t-faint">An agent reads the description to decide whether the skill applies.</Words>
      <Spot className="sc-k-tabs" box={{ x: 358, y: 188 }}>
        <span className="sc-tab sc-tab-on">Write</span>
        <span className="sc-tab">Preview</span>
      </Spot>
      <Spot className="sc-k-area" box={{ x: 358, y: 236, width: 420, height: 24 }}>
        <Typed name="text" text={TEXT} hint="Required" x={0} y={0} />
      </Spot>
      <Field box={{ x: 358, y: 330, width: 420, height: 34 }} label="Everybody in the workspace">
        <span className="sc-k-chosen"><Check size={11} strokeWidth={3} /></span>
      </Field>
      <Field box={{ x: 358, y: 364, width: 420, height: 34 }} label="Only picked people (its creator and admins always do)" />
      <Button name="create" box={CREATE} words="Create" />
    </div>
  );
}

function Made(): ReactNode {
  return (
    <div className="sc-t-layer sc-k-hidden" data-n="page">
      <Words x={358} y={40}>
        <span className="sc-t-muted">Skills</span>
        <ChevronRight size={14} />
        <span className="sc-t-strong">{NAME}</span>
      </Words>
      <Words x={700} y={40} tone="sc-t-muted">
        <History size={13} />
        History
      </Words>
      <Words x={358} y={84} tone="sc-t-small">Written here · by you</Words>
      <Field box={{ x: 358, y: 112, width: 420, height: 36 }} label="Name">{NAME}</Field>
      <Field box={{ x: 358, y: 148, width: 420, height: 36 }} label="Description">{ABOUT}</Field>
      <Spot className="sc-k-tabs" box={{ x: 358, y: 196 }}>
        <span className="sc-tab sc-tab-on">Write</span>
        <span className="sc-tab">Preview</span>
      </Spot>
      <Words x={358} y={244} tone="sc-k-text">{TEXT}</Words>
    </div>
  );
}

function Row({ y, name, title }: { y: number; name?: string; title: string }): ReactNode {
  return (
    <Spot className="sc-k-link" name={name} box={{ x: 398, y, width: 380, height: 64 }}>
      <span className="sc-k-title">{title}</span>
      <span className="sc-k-said">In use</span>
      <Flip x={346} y={22} />
    </Spot>
  );
}

function Given(): ReactNode {
  return (
    <div className="sc-t-layer sc-k-hidden" data-n="agent">
      <AgentPage section="Skills" shown={4} />
      <Row y={80} title="Careful review" />
      <Row y={144} title={NAME} name="given" />
      <div className="sc-t-layer" data-n="choose">
        <Field box={{ x: 398, y: 160, width: 380, height: 40 }} label="Give a skill" />
        <Spot className="sc-k-choose" name="choose.press" box={CHOOSE}>
          Choose
          <ChevronsUpDown size={13} />
        </Spot>
      </div>
      <div className="sc-menu sc-k-menu" data-n="menu" style={place({ x: PICK.x, y: PICK.y, width: PICK.width })}>
        <div className="sc-row" data-n="pick.press">
          <div className="sc-wash" data-n="row.pick" />
          <span>{NAME}</span>
        </div>
      </div>
    </div>
  );
}

function World(): ReactNode {
  return (
    <>
      <div data-n="team.side">
        <TeamSide active="skills" agent="both" skills="grows" />
      </div>
      <Form />
      <Made />
      <Given />
    </>
  );
}

const film: Film = begun({ length: LENGTH, frameAt, stillFrame, World }, { page: () => <SkillsIntro />, sign: [852, 46], skip: 0.6, team: true });
export default film;
