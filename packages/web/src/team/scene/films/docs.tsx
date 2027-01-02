import { ChevronRight, Ellipsis, Heading, Image, List as Bulleted, ListOrdered, ListTodo, MessageSquare, Send, Table, TextQuote, Type, X } from "lucide-react";
import type { ReactNode } from "react";
import { Face, List, Spot, Typed, place } from "../parts/pieces";
import { begun } from "../begun";
import { DocsIntro } from "../intro";
import type { Film } from "../Scene";
import { AGENTS, BARS, BOX, frameAt, LENGTH, STEPS, stillFrame, TITLE } from "./docs.data";
import { Busy } from "./paper";
import "./paper.css";
import "./docs.css";

const DOCK = [Type, Heading, Bulleted, ListOrdered, ListTodo, TextQuote, Table, Image, Ellipsis];

function World(): ReactNode {
  return (
    <>
      <div className="sc-p-row sc-doc-trail" style={place({ x: 20, y: 36 })}>
        <span className="sc-p-muted">All documents</span>
        <span className="sc-p-faint">
          <ChevronRight size={14} />
        </span>
        <span className="sc-doc-crumb">
          <span data-n="crumb.before">Untitled</span>
          <span data-n="crumb.after">{TITLE}</span>
        </span>
      </div>
      <div className="sc-p-row sc-p-faint sc-p-small" style={place({ x: 750, y: 36 })}>
        <span className="sc-doc-crumb sc-doc-saved">
          <span data-n="saved.before">Saved</span>
          <span data-n="saved.after">Saving…</span>
        </span>
      </div>
      <Spot className="sc-doc-talk" box={{ x: 826, y: 31, width: 32, height: 32 }}>
        <MessageSquare size={16} />
      </Spot>
      <Spot className="sc-doc-more" box={{ x: 866, y: 29, width: 36, height: 36 }}>
        <Ellipsis size={16} />
      </Spot>
      <div className="sc-p-rule" style={place({ x: 0, y: 72, width: 920 })} />
      <Paper />
      <div className="sc-p" data-n="talk">
        <Talk />
      </div>
      <List name="menu" box={{ x: BOX.x, y: BOX.y - 96, width: 220 }} rows={AGENTS} />
    </>
  );
}

function Paper(): ReactNode {
  return (
    <>
      <span className="sc-p sc-p-faint sc-p-small" data-n="meta" style={place({ x: 60, y: 92 })}>Shared · changed just now</span>
      <div className="sc-doc-title">
        <Typed name="title" text={TITLE} hint="Untitled" x={60} y={114} />
      </div>
      {BARS.map((one, index) => (
        <span key={index} className="sc-p-wipe" data-n={`bar${index}`} style={place({ x: 60, y: one.y, width: one.width })} />
      ))}
      <span className="sc-p sc-doc-heading" data-n="heading" style={place({ x: 60, y: 244 })}>Before launch</span>
      {STEPS.map((words, index) => (
        <div key={words} className="sc-p" data-n={`step${index}`}>
          <div className="sc-p-glow" data-n={`step${index}.glow`} style={place({ x: 54, y: 280 + index * 34, width: 340, height: 30 })} />
          <span className="sc-p sc-doc-step" style={place({ x: 62, y: 285 + index * 34 })}>{`${index + 1}. ${words}`}</span>
        </div>
      ))}
      <div className="sc-doc-dock" data-n="doc.dock" style={place({ x: 128, y: 387 })}>
        {DOCK.map((Sign, index) => (
          <span key={index}>
            <Sign size={18} />
          </span>
        ))}
      </div>
    </>
  );
}

function Talk(): ReactNode {
  return (
    <>
      <div className="sc-doc-side" style={place({ x: 620, y: 73, width: 300, height: 407 })} />
      <div className="sc-tab sc-tab-head sc-tab-on sc-doc-tab" style={place({ x: 636, y: 73, width: 43 })}>
        <span>Open</span>
        <span className="sc-doc-crumb sc-doc-count">
          <span data-n="count.before">0</span>
          <span data-n="count.after">1</span>
        </span>
      </div>
      <div className="sc-tab sc-tab-head sc-doc-tab" style={place({ x: 703, y: 73, width: 70 })}>
        <span>Resolved</span>
        <span className="sc-doc-count">0</span>
      </div>
      <span className="sc-p sc-p-faint" style={place({ x: 884, y: 88 })}>
        <X size={16} />
      </span>
      <div className="sc-p-rule" style={place({ x: 620, y: 119, width: 300 })} />
      <span className="sc-p sc-p-faint sc-p-small" data-n="none" style={place({ x: 640, y: 134 })}>No open discussions.</span>
      <div className="sc-p-plate sc-p-hidden sc-doc-run" data-n="run" style={place({ x: 632, y: 131, width: 276, height: 34 })}>
        <span className="sc-doc-face">
          <Face who="builder" />
        </span>
        <span className="sc-p sc-p-muted" style={place({ x: 38, y: 7 })}>Builder is working</span>
        <Busy name="busy" x={248} y={10} />
      </div>
      <div className="sc-p-plate sc-p-hidden" data-n="thread" style={place({ x: 632, y: 173, width: 276, height: 70 })}>
        <span className="sc-doc-face">
          <Face who="max" />
        </span>
        <span className="sc-p sc-p-strong sc-p-small" style={place({ x: 38, y: 8 })}>Max</span>
        <span className="sc-p sc-doc-mention" style={place({ x: 38, y: 34 })}>@Builder</span>
      </div>
      <div className="sc-p-plate sc-p-hidden" data-n="reply" style={place({ x: 652, y: 251, width: 256, height: 60 })}>
        <span className="sc-doc-face">
          <Face who="builder" />
        </span>
        <span className="sc-p sc-p-strong sc-p-small" style={place({ x: 38, y: 8 })}>Builder</span>
        <span className="sc-p" style={place({ x: 38, y: 30 })}>Added the steps.</span>
      </div>
      <div className="sc-p-plate sc-doc-box" style={place(BOX)}>
        <span className="sc-p sc-p-faint" data-n="box.hint" style={place({ x: 12, y: 12 })}>Comment on the document…</span>
        <span className="sc-p sc-p-hidden" data-n="box.at" style={place({ x: 12, y: 12 })}>@</span>
        <span className="sc-p sc-p-hidden sc-doc-mention" data-n="box.name" style={place({ x: 12, y: 12 })}>@Builder</span>
        <i className="sc-p sc-doc-caret" data-n="box.caret" style={place({ x: 13, y: 12 })} />
        <div className="sc-doc-send" data-n="send.button">
          <div className="sc-doc-ready" data-n="send.ready" />
          <Send size={16} />
        </div>
      </div>
    </>
  );
}

const film: Film = begun({ length: LENGTH, frameAt, stillFrame, World }, { page: () => <DocsIntro />, sign: [888, 46], skip: 0.2 });
export default film;
