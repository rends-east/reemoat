import { ChevronRight, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Spot, Typed, place } from "../parts/pieces";
import { begun } from "../begun";
import { AppsIntro } from "../intro";
import type { Film } from "../Scene";
import { AgentPage, Field, Flip, TeamSide, Words } from "../team/kit";
import { ADD, CHOOSE, frameAt, GIVE, LENGTH, NAME, PICK, stillFrame } from "./apps.data";
import "./apps.css";

const ADDRESS = "https://tracker.example/mcp";

function Form(): ReactNode {
  return (
    <div className="sc-t-layer" data-n="form">
      <Words x={358} y={40} tone="sc-t-strong">New app</Words>
      <Field box={{ x: 358, y: 82, width: 420, height: 36 }} label="Name">
        <span className="sc-p-faint" data-n="name.asked">Name this app…</span>
      </Field>
      <Spot className="sc-p-name" box={{ x: 724, y: 87, width: 54, height: 26 }}>
        <Typed name="app" text={NAME} hint="" x={0} y={0} />
      </Spot>
      <Field box={{ x: 358, y: 118, width: 420, height: 36 }} label="Address">
        <span className="sc-p-mono">{ADDRESS}</span>
      </Field>
      <Field box={{ x: 358, y: 154, width: 420, height: 36 }} label="Advanced">
        <ChevronRight size={14} />
      </Field>
      <Button name="add" box={ADD} words="Add" />
    </div>
  );
}

function Account({ y, title }: { y: number; title: string }): ReactNode {
  return (
    <Spot className="sc-p-link" box={{ x: 358, y, width: 420, height: 56 }}>
      <span className="sc-p-title">{title}</span>
      <span className="sc-p-note">Not connected</span>
      <span className="sc-p-connect">Connect</span>
    </Spot>
  );
}

function Made(): ReactNode {
  return (
    <div className="sc-t-layer sc-p-hidden" data-n="page">
      <Words x={358} y={40}>
        <span className="sc-t-muted">Apps</span>
        <ChevronRight size={14} />
        <span className="sc-t-strong">{NAME}</span>
      </Words>
      <Words x={358} y={84} tone="sc-t-small">{ADDRESS}</Words>
      <Account y={112} title="My account" />
      <Account y={168} title="The team's account" />
    </div>
  );
}

function Link({ y, name, title }: { y: number; name?: string; title: string }): ReactNode {
  return (
    <Spot className="sc-p-link" name={name} box={{ x: 398, y, width: 380, height: 50 }}>
      <span className="sc-p-title">{title}</span>
      <span className="sc-p-note">In use</span>
      <Flip x={346} y={15} />
    </Spot>
  );
}

function Given(): ReactNode {
  return (
    <div className="sc-t-layer sc-p-hidden" data-n="agent">
      <AgentPage section="Tools" shown={4} />
      <Words x={398} y={68} tone="sc-t-section">Apps</Words>
      <Link y={92} title="issues" />
      <Link y={142} title={NAME} name="given" />
      <div className="sc-t-layer" data-n="choose">
        <Field box={{ x: 398, y: 142, width: 380, height: 28 }} label="Give an app" />
        <Spot className="sc-p-choose" name="choose.press" box={CHOOSE}>
          Choose
          <ChevronsUpDown size={13} />
        </Spot>
      </div>
      <div className="sc-t-layer sc-p-hidden" data-n="asked">
        <Field box={{ x: 398, y: 170, width: 380, height: 28 }} label="Whose account">
          Each person's own account
          <ChevronsUpDown size={13} />
        </Field>
        <Field box={{ x: 398, y: 198, width: 380, height: 28 }} label="How much">
          Everything
          <ChevronsUpDown size={13} />
        </Field>
        <Spot className="sc-p-give" name="give.press" box={GIVE}>
          <span className="sc-wash" data-n="give.hover" />
          <span className="sc-p-word">Give</span>
        </Spot>
      </div>
      <div className="sc-menu sc-p-menu" data-n="menu" style={place({ x: PICK.x, y: PICK.y, width: PICK.width })}>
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
        <TeamSide active="apps" agent="both" />
      </div>
      <Form />
      <Made />
      <Given />
    </>
  );
}

const film: Film = begun({ length: LENGTH, frameAt, stillFrame, World }, { page: () => <AppsIntro />, sign: [888, 46], skip: 0.6, team: true });
export default film;
