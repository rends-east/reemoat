import { Check, ChevronDown, Ellipsis, Folder, Maximize2, Paperclip, Search, Tag, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { StatusMark } from "../parts";
import { MENU, WIN, type Assignee } from "./newTask.data";
import { Face, Lit, place, Window } from "./parts/pieces";
import "./newTask.css";

export const ASSIGNEE_NAME: Record<Assignee, string> = { me: "Rin", builder: "Builder" };

export function Person({ who }: { who: Assignee }): ReactNode {
  return who === "me" ? <span className="sc-face sc-person">R</span> : <Face who="builder" />;
}

export function RealNewTask({ title, pick }: { title: string; pick: Assignee | null }): ReactNode {
  return (
    <>
      <div className="sc-cw-dim" data-n="dim" />
      <Window name="sheet" size={WIN} title="">
        <span className="sc-cw-tabs">
          <span className="sc-tab sc-tab-window sc-tab-on">Write manually</span>
          <span className="sc-tab sc-tab-window">Ask an agent</span>
        </span>
        <i className="sc-cw-rule" />
        <span className="sc-cw-larger">
          <Maximize2 size={16} />
        </span>
        <span className="sc-cw-title">
          <span className="sc-hint" data-n="title.hint">
            Task title
          </span>
          <i className="sc-caret" data-n="title.caret0" />
          {[...title].map((letter, index) => (
            <span key={index} className="sc-letter">
              <span data-n={`title.letter${index}`}>{letter}</span>
              <i className="sc-caret sc-after" data-n={`title.caret${index + 1}`} />
            </span>
          ))}
        </span>
        <span className="sc-cw-description">Add a description…</span>
        <span className="sc-chips sc-cw-chips">
          <span className="sc-chip">
            <StatusMark status="todo" size={12} />
            To do
            <span className="sc-cw-arrow">
              <ChevronDown size={10} />
            </span>
          </span>
          <span className="sc-chip">
            <Folder size={12} />
            Project
            <span className="sc-cw-arrow">
              <ChevronDown size={10} />
            </span>
          </span>
          <span className="sc-chip">
            Priority
            <span className="sc-cw-arrow">
              <ChevronDown size={10} />
            </span>
          </span>
          <span className="sc-chip">
            <Tag size={12} />
            Labels
          </span>
          <span className="sc-chip">
            <Paperclip size={12} />
            Attach files
          </span>
          <span className="sc-chip">
            <Ellipsis size={12} />
          </span>
        </span>
        <div className="sc-cw-line">
          <span className="sc-cw-label">Assignee</span>
          <span className="sc-cw-value">
            <div className="sc-wash" data-n="who.hover" />
            <span className="sc-cw-said" data-n="who.nobody">
              Nobody yet
              <ChevronDown size={12} className="sc-cw-open" />
            </span>
            {pick !== null && (
              <span className="sc-cw-said sc-cw-after" data-n="who.chosen">
                <Person who={pick} />
                {ASSIGNEE_NAME[pick]}
                <ChevronDown size={12} className="sc-cw-open" />
              </span>
            )}
          </span>
        </div>
        <div className="sc-button sc-waits sc-cw-create" data-n="create.button">
          <span className="sc-cw-words" data-n="off.plain">
            Create task
          </span>
          {pick === "builder" && (
            <span className="sc-cw-words sc-cw-after" data-n="off.start">
              Create and start
            </span>
          )}
          <Lit name="create">
            <div className="sc-wash sc-finish-hover" data-n="create.hover" />
            <span className="sc-cw-words" data-n="create.plain">
              Create task
            </span>
            {pick === "builder" && (
              <span className="sc-cw-words sc-cw-after" data-n="create.start">
                Create and start
              </span>
            )}
          </Lit>
        </div>
      </Window>
      {pick !== null && <People />}
    </>
  );
}

function People(): ReactNode {
  return (
    <div className="sc-menu sc-cw-menu" data-n="menu" style={place(MENU)}>
      <span className="sc-cw-search">
        <Search size={14} />
        Search
      </span>
      <span className="sc-cw-row sc-cw-nobody">
        <UserRound size={16} />
        Nobody yet
        <Check size={14} className="sc-cw-tick" />
      </span>
      <span className="sc-cw-group sc-cw-people">People</span>
      <span className="sc-cw-row sc-cw-me">
        <span className="sc-wash" data-n="row.me" />
        <Person who="me" />
        {ASSIGNEE_NAME.me}
      </span>
      <span className="sc-cw-group sc-cw-agents">Agents</span>
      <span className="sc-cw-row sc-cw-builder">
        <span className="sc-wash" data-n="row.builder" />
        <Face who="builder" />
        {ASSIGNEE_NAME.builder}
      </span>
    </div>
  );
}
