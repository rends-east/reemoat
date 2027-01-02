import { ArrowLeft, Blocks, BarChart3, ChevronRight, ChevronsUpDown, Ellipsis, ListFilter, Monitor, Plus, Search, SlidersHorizontal, Sparkles, Upload, Users, Check, X } from "lucide-react";
import type { ReactNode } from "react";
import { Act, Button, Face, place, Spot, type Who } from "../parts/pieces";
import { SIDE, SideHead, SidePanel, SideRow, SideStrip } from "../parts/side";
import type { Film } from "../Scene";
import { Big, Words } from "../team/kit";
import { CREATE, frameAt, LEADERS, LENGTH, MENU, SPARES, stillFrame, TITLE } from "./squads.data";
import "./squads.css";

const NAMES: Record<Who, string> = { ada: "Ada", builder: "Builder", max: "Max" };
const LIST = SIDE.top + 89.5;
const RES = LIST + 2 * SIDE.step + SIDE.row + SIDE.gap;

function Side(): ReactNode {
  const row = (index: number, icon: ReactNode, words: string, end?: ReactNode): ReactNode => <SideRow y={RES + 20 + index * SIDE.step} icon={icon} words={words} end={end} />;
  return (
    <SidePanel title="Team">
      <SideStrip y={SIDE.top + 55.5} />
      <SideRow y={LIST} icon={<Face who="ada" />} words="Ada" />
      <SideRow y={LIST + SIDE.step} icon={<Face who="builder" />} words="Builder" />
      <SideRow y={LIST + 2 * SIDE.step} icon="🚢" words="Release crew" />
      <div className="sc-s-layer">
        <SideHead y={RES} title="Resources" add={false} />
        {row(0, <Users size={16} />, "Members", 2)}
        {row(1, <Sparkles size={16} />, "Skills", 0)}
        {row(2, <Blocks size={16} />, "Apps")}
        {row(3, <Monitor size={16} />, "Machines", "1 online")}
        {row(4, <BarChart3 size={16} />, "Analytics")}
      </div>
    </SidePanel>
  );
}

function Head({ words, children }: { words: string; children?: ReactNode }): ReactNode {
  return (
    <>
      <Spot className="sc-s-back" box={{ x: 262, y: 34 }}>
        <ArrowLeft size={16} />
      </Spot>
      <Words x={298} y={40}>
        <span className="sc-t-muted">Squads</span>
        <ChevronRight size={14} />
        <span className="sc-t-strong">{words}</span>
      </Words>
      {children}
    </>
  );
}

function Sheet({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <div className="sc-page sc-s-sheet" data-n={name}>
      <div className="sc-s-in" data-n={`${name}.in`}>{children}</div>
    </div>
  );
}

function Row({ y, label, rule, children }: { y: number; label: string; rule?: number; children?: ReactNode }): ReactNode {
  return (
    <>
      <Words x={280} y={y}>{label}</Words>
      {children}
      {rule !== undefined && <Spot className="sc-s-rule" box={{ x: 280, y: rule, width: 500, height: 1 }} />}
    </>
  );
}

function Pick({ name, box, rows, search }: { name: string; box: { x: number; y: number; width: number }; rows: readonly { head?: string; who?: Who; key?: string }[]; search?: boolean }): ReactNode {
  return (
    <div className="sc-menu" data-n={name} style={place(box)}>
      {search === true && (
        <div className="sc-s-search">
          <Search size={14} />
        </div>
      )}
      {rows.map((one) =>
        one.head !== undefined ? (
          <div key={one.head} className="sc-s-group">{one.head}</div>
        ) : (
          <div key={`${one.key}.${one.who}`} className="sc-row">
            <div className="sc-wash" data-n={`row.sq.${one.who}`} />
            <Face who={one.who!} />
            <span>{NAMES[one.who!]}</span>
            {one.key === "spare" && (
              <span className="sc-s-tick" data-n={`sq.tick.${one.who}`}><Check size={14} /></span>
            )}
          </div>
        ),
      )}
    </div>
  );
}

function NewPage(): ReactNode {
  return (
    <Sheet name="sq.new">
      <Head words="New squad" />
      <div className="sc-s-layer" data-n="sq.new.top">
      <Row y={78} label="Picture" rule={115}>
        <Spot className="sc-s-picture" box={{ x: 732, y: 64, width: 48, height: 48 }}>
          <Users size={20} />
        </Spot>
      </Row>
      <Row y={128} label="Name" rule={159}>
        <Spot className="sc-s-name" box={{ x: 476, y: 125, width: 304, height: 26 }}>
          <span className="sc-s-hint" data-n="sq.name.hint">Name this squad…</span>
          {Array.from({ length: TITLE.length + 1 }, (_, count) => (
            <span key={count} className="sc-s-word" data-n={`sq.name.word${count}`}>
              {TITLE.slice(0, count)}
              <i className="sc-s-bar" data-n={`sq.name.bar${count}`} />
            </span>
          ))}
        </Spot>
      </Row>
      <Row y={172} label="Description">
        <Spot className="sc-s-field" box={{ x: 476, y: 168, width: 304, height: 28 }}>What it is for</Spot>
      </Row>
      </div>
      <div className="sc-s-layer" data-n="sq.scroll">
      <div className="sc-s-layer" data-n="sq.new.members">
      <div className="sc-s-layer" data-n="sq.above">
      <Words x={280} y={237} tone="sc-t-strong">Members</Words>
      <Row y={269} label="Leader" rule={300}>
        <Spot className="sc-s-pick" name="sq.pick.press" box={{ x: 560, y: 269, width: 220, height: 20 }}>
          Choose an agent
          <ChevronsUpDown size={14} />
        </Spot>
        <Spot className="sc-s-pick sc-s-led" name="sq.led" box={{ x: 560, y: 269, width: 220, height: 20 }}>
          <Face who="ada" />
          Ada
          <ChevronsUpDown size={14} />
        </Spot>
      </Row>
      {(["builder", "max"] as const).map((who, index) => (
        <div key={who} className="sc-s-member" data-n={`sq.m.${who}`} style={place({ x: 280, y: 301 + index * 44, width: 500, height: 44 })}>
          <Face who={who} />
          <span>{NAMES[who]}</span>
          <span className="sc-s-role">Role</span>
          <span className="sc-s-remove">
            <X size={16} />
          </span>
        </div>
      ))}
      </div>
      <div className="sc-s-add" data-n="sq.addrow.press" style={place({ x: 280, y: 314 })}>
        Add a member
      </div>
      <Words x={280} y={483} tone="sc-t-strong">Instructions</Words>
      <Spot className="sc-s-doc" box={{ x: 280, y: 515, width: 500, height: 132 }}>What every member should know</Spot>
      </div>
      </div>
      <Spot className="sc-s-foot" box={{ x: 272, y: 404, width: 516, height: 128 }} />
      <Button name="sq.create" box={CREATE} words="Create squad" />
      <Pick name="sq.leaders" box={LEADERS} search rows={[{ who: "ada", key: "lead" }, { who: "builder", key: "lead2" }]} />
      <Pick name="sq.spares" box={SPARES} search rows={[{ head: "Agents" }, { who: "builder", key: "spare" }, { head: "People" }, { who: "max", key: "spare" }]} />
    </Sheet>
  );
}

function SquadPage(): ReactNode {
  const member = (who: Who, y: number, said: string, lead: boolean): ReactNode => (
    <div className="sc-s-one" data-n={lead ? undefined : `sq.row.${who}`} style={place({ x: 272, y, width: 396, height: 60 })}>
      <Spot className="sc-s-big" box={{ x: 0, y: 16, width: 28, height: 28 }}>
        <Big who={who} size={28} />
      </Spot>
      <Words x={44} y={0}>
        <span className="sc-t-strong">{NAMES[who]}</span>
        {lead && <span className="sc-s-badge">Leader</span>}
      </Words>
      <Words x={44} y={20} tone="sc-t-small">{said}</Words>
      <Spot className="sc-s-role-field" name={`sq.role.${who}`} box={{ x: 44, y: 40, width: 352, height: 20 }}>Add a role</Spot>
    </div>
  );
  return (
    <Sheet name="sq.page">
      <div className="sc-s-layer" data-n="sq.page.top">
      <Head words={TITLE}>
        <Spot className="sc-s-assign" box={{ x: 768, y: 34, width: 96, height: 28 }}>Assign work</Spot>
        <Spot className="sc-s-more" box={{ x: 872, y: 32, width: 32, height: 32 }}>
          <Ellipsis size={16} />
        </Spot>
      </Head>
      </div>
      <Spot className="sc-s-picture" box={{ x: 272, y: 70, width: 48, height: 48 }}>
        <Users size={22} />
      </Spot>
      <Words x={334} y={68} tone="sc-t-head">{TITLE}</Words>
      <Words x={334} y={105} tone="sc-t-faint">Add a description</Words>
      <Words x={272} y={158}>
        <span className="sc-t-strong">Members</span>
        <span className="sc-s-counts">
          {[1, 2, 3].map((count) => (
            <span key={count} data-n={`sq.count${count}`}>{count}</span>
          ))}
        </span>
      </Words>
      <svg className="sc-s-lines" width="920" height="480" viewBox="0 0 920 480">
        <path data-n="sq.line.builder" d="M272 262 H668" pathLength="1" />
        <path data-n="sq.line.max" d="M272 347 H668" pathLength="1" />
      </svg>
      {member("ada", 190, "Ready", true)}
      {member("builder", 275, "Ready", false)}
      {member("max", 360, "Person", false)}
      <div className="sc-s-layer" data-n="sq.after">
        <Words x={272} y={276} tone="sc-t-strong">Add member</Words>
        <Words x={272} y={330} tone="sc-t-strong">How work goes round</Words>
      </div>
      <div className="sc-s-props sc-s-layer" data-n="sq.page.props">
        <Words x={688} y={68} tone="sc-t-section">Properties</Words>
        <Words x={688} y={98} tone="sc-t-small">Leader</Words>
        <Words x={776} y={98}>
          <Face who="ada" />
          Ada
        </Words>
        <Words x={688} y={128} tone="sc-t-small">Members</Words>
        <Words x={776} y={128}>3 members</Words>
        <Words x={688} y={158} tone="sc-t-small">Visibility</Words>
        <Words x={776} y={158}>Workspace</Words>
        <Words x={688} y={188} tone="sc-t-small">Created by</Words>
        <Words x={776} y={188}>Rin</Words>
      </div>
    </Sheet>
  );
}

const COLUMNS = [{ words: "Leader", x: 600 }, { words: "Members", x: 770 }] as const;

function List(): ReactNode {
  return (
    <div className="sc-s-layer" data-n="sq.list">
      <Spot className="sc-s-sign" box={{ x: 800, y: 31, width: 32, height: 32 }}>
        <ListFilter size={16} />
      </Spot>
      <Spot className="sc-s-sign" box={{ x: 836, y: 31, width: 32, height: 32 }}>
        <SlidersHorizontal size={16} />
      </Spot>
      <div className="sc-s-layer" data-n="sq.list.left">
      <Words x={268} y={40} tone="sc-t-strong">Squads</Words>
      <span className="sc-tab sc-tab-on sc-s-tabs" style={place({ x: 272, y: 78 })}>
        All squads <i>1</i>
      </span>
      <span className="sc-tab sc-s-tabs" style={place({ x: 376, y: 78 })}>
        My squads <i>1</i>
      </span>
        <Words x={268} y={127} tone="sc-t-faint">Squad</Words>
      <Words x={268} y={175}>
        <span className="sc-s-emoji">🚢</span>
        <span className="sc-t-strong">Release crew</span>
        <span className="sc-t-muted">Gets a change out</span>
      </Words>
      </div>
      {COLUMNS.map((one) => (
        <Words key={one.words} x={one.x + 8} y={127} tone="sc-t-faint">{one.words}</Words>
      ))}
      <Spot className="sc-s-rule" box={{ x: 268, y: 162, width: 636, height: 1 }} />
      <Words x={608} y={175}>
        <Face who="builder" />
        Builder
      </Words>
      <Words x={778} y={175}>
        <Face who="ada" />
        <Face who="builder" />
      </Words>
      <Spot className="sc-s-sign" box={{ x: 868, y: 169, width: 32, height: 32 }}>
        <Ellipsis size={16} />
      </Spot>
      <Spot className="sc-s-rule" box={{ x: 268, y: 208, width: 636, height: 1 }} />
    </div>
  );
}

function World(): ReactNode {
  return (
    <>
      <Side />
      <Spot className="sc-s-plus" box={{ x: 872, y: 31, width: 32, height: 32 }}>
        <Act name="sq.add">
          <Plus size={18} />
        </Act>
      </Spot>
      <List />
      <div className="sc-menu" data-n="sq.menu" style={place(MENU)}>
        <div className="sc-row">
          <div className="sc-wash" data-n="row.sq.new" />
          <Plus size={14} />
          <span>New squad</span>
        </div>
        <div className="sc-row">
          <Upload size={14} />
          <span>Import squad</span>
        </div>
      </div>
      <NewPage />
      <SquadPage />
    </>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
