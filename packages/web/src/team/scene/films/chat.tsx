import { ArrowUp, Ellipsis, MessageSquarePlus, PanelLeftClose, Pin, PinOff, Plus, Search } from "lucide-react";
import type { ReactNode } from "react";
import { Act, Face, Spot, Typed, place } from "../parts/pieces";
import type { Film } from "../Scene";
import { AGENT, BOX, DX, frameAt, LENGTH, MENU, NEW, PILLS, QUESTION, SEND, stillFrame } from "./chat.data";
import { Busy } from "./paper";
import "./paper.css";
import "./chat.css";

const LEFT = 200 + DX;

function Panel(): ReactNode {
  return (
    <>
      <div data-n="page.top" className="sc-chat-top" />
      <div className="sc-chat-panel" />
      <div className="sc-chat-edge" data-n="head.edge" style={place({ x: 249, y: 70, width: 831 })} />
      <span className="sc-p sc-chat-side" style={place({ x: 16, y: 36 })}>Chat</span>
      <div className="sc-chat-sign" style={place({ x: NEW.x - 16, y: NEW.y - 16 })}>
        <Act name="new">
          <MessageSquarePlus size={16} />
        </Act>
      </div>
      <div className="sc-chat-sign" style={place({ x: 208, y: 30 })}>
        <Act>
          <PanelLeftClose size={16} />
        </Act>
      </div>
      <span className="sc-p sc-chat-none" data-n="none" style={place({ x: 16, y: 89 })}>No chats yet…</span>
      <div className="sc-p sc-p-hidden sc-chat-item" data-n="chat" style={place({ x: 8, y: 74, width: 232, height: 48 })}>
        <span className="sc-chat-mini" style={place({ x: 8, y: 8, width: 32, height: 32 })}>
          <Face who="builder" />
        </span>
        <span className="sc-p sc-chat-name" style={place({ x: 48, y: 5 })}>{QUESTION}</span>
        <span className="sc-p sc-chat-detail" data-n="chat.working" style={place({ x: 48, y: 25 })}>Builder · Working</span>
        <span className="sc-p sc-chat-detail" data-n="chat.said" style={place({ x: 48, y: 25 })}>Builder · One task is due…</span>
      </div>
    </>
  );
}

function World(): ReactNode {
  return (
    <>
      <Panel />
      <div className="sc-p sc-chat-empty" data-n="empty" style={place({ x: 249, y: 206, width: 671, height: 100 })}>
        <span>Ask your agents anything</span>
        <span className="sc-chat-start">
          <MessageSquarePlus size={16} />
          Start a chat
        </span>
      </div>
      <div className="sc-p sc-p-hidden" data-n="opened">
        <span className="sc-chat-mini" style={place({ x: 269, y: 34, width: 24, height: 24 })}>
          <Face who="builder" />
        </span>
        <span className="sc-p sc-chat-who" style={place({ x: 301, y: 36 })}>Builder</span>
        <span className="sc-p sc-p-hidden sc-chat-head" data-n="head.title" style={place({ x: 355, y: 37 })}>{QUESTION}</span>
        <Spot className="sc-chat-more" box={{ x: 872, y: 28, width: 36, height: 36 }}>
          <Ellipsis size={16} />
        </Spot>
      </div>
      <Greeting />
      <Answer />
      <Composer />
      <div className="sc-p sc-chat-bubble sc-p-hidden" data-n="bubble" style={place({ x: 522 + DX, y: 94, width: 198 })}>
        {QUESTION}
      </div>
      <Picker />
    </>
  );
}

function Picker(): ReactNode {
  return (
    <div className="sc-menu sc-chat-menu" data-n="menu" style={place(MENU)}>
      <span className="sc-p sc-chat-find" style={place({ x: 12, y: 13, width: 264 })}>
        <Search size={14} />
        Find an agent
      </span>
      <span className="sc-p sc-chat-group" style={place({ x: 24, y: 50 })}>My agents</span>
      <div className="sc-p sc-chat-pick" data-n="agent.press" style={place({ x: AGENT.x - MENU.x, y: AGENT.y - MENU.y, width: AGENT.width })}>
        <div className="sc-wash" data-n="row.agent" />
        <Face who="builder" />
        <span>Builder</span>
        <PinOff size={14} />
      </div>
      <div className="sc-p sc-chat-pick" style={place({ x: AGENT.x - MENU.x, y: AGENT.y - MENU.y + 30, width: AGENT.width })}>
        <Face who="ada" />
        <span>Ada</span>
        <Pin size={14} />
      </div>
    </div>
  );
}

function Greeting(): ReactNode {
  return (
    <div className="sc-p sc-p-hidden" data-n="hello">
      <div className="sc-p" data-n="hello.head">
        <Spot className="sc-chat-avatar" box={{ x: 436 + DX, y: 100, width: 48, height: 48 }}>
          <Face who="builder" />
        </Spot>
        <span className="sc-p sc-chat-title" style={place({ x: 260 + DX, y: 156, width: 400 })}>Hi, this is Builder</span>
        <span className="sc-p sc-p-muted sc-chat-about" style={place({ x: 260 + DX, y: 184, width: 400 })}>Ask about the work, or hand over something small.</span>
      </div>
      {PILLS.map((words, index) => (
        <span key={words} className="sc-p sc-chat-pill" style={place({ x: 310 + DX, y: 214 + index * 36, width: 300 })}>{words}</span>
      ))}
    </div>
  );
}

function Answer(): ReactNode {
  return (
    <>
      <div className="sc-p sc-p-hidden" data-n="working">
        <div className="sc-chat-badge" style={place({ x: LEFT, y: 142, width: 112, height: 28 })} />
        <Busy name="busy" x={LEFT + 12} y={149} />
        <span className="sc-p sc-chat-live" style={place({ x: LEFT + 32, y: 146 })}>Working</span>
      </div>
      <span className="sc-p sc-p-hidden sc-chat-text" data-n="line0" style={place({ x: LEFT, y: 150 })}>One task is due this week:</span>
      <span className="sc-p sc-p-hidden sc-chat-text" data-n="line1" style={place({ x: LEFT, y: 180 })}>
        <b>WEB-12</b>, New pricing page, is in progress.
      </span>
      <span className="sc-p sc-p-hidden sc-chat-text" data-n="line2" style={place({ x: LEFT, y: 210 })}>It is due on Friday, and Ada is on it.</span>
      <span className="sc-p sc-p-hidden sc-p-faint sc-chat-worked" data-n="worked" style={place({ x: LEFT, y: 246 })}>Worked for 6s · 3 steps</span>
    </>
  );
}

function Composer(): ReactNode {
  return (
    <div className="sc-p sc-p-hidden" data-n="composer">
      <div className="sc-p-box sc-chat-composer" style={place(BOX)} />
      <div className="sc-chat-input">
        <Typed name="ask" text={QUESTION} hint="Message Builder…" x={BOX.x + 18} y={BOX.y + 14} />
      </div>
      <span className="sc-p sc-p-muted" style={place({ x: BOX.x + 16, y: BOX.y + 50 })}>
        <Plus size={18} />
      </span>
      <div className="sc-chat-send" data-n="send.button" style={place(SEND)}>
        <ArrowUp size={18} />
        <div className="sc-chat-ready" data-n="send.ready">
          <ArrowUp size={18} />
        </div>
      </div>
    </div>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
