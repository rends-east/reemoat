import { Check, Copy, Plus, X } from "lucide-react";
import type { ReactNode } from "react";
import { AgentGlyph } from "../../../ui/AgentIcons";
import { Button, Scrim, Spot } from "../parts/pieces";
import type { Film } from "../Scene";
import { TeamSide, Words } from "../team/kit";
import { frameAt, LENGTH, LINES, NAME, stillFrame } from "./machines.data";
import "./machines.css";

const COMMAND = "curl -fsSL 'https://team.example.com/install.sh' | sh -s -- --enroll-code '7KQ2-…'";

function Table(): ReactNode {
  return (
    <>
      <div className="sc-m-layer" data-n="heads">
        <div className="sc-m-layer" data-n="left.head">
          <Words x={268} y={83} tone="sc-t-section">Machine</Words>
        </div>
        <Words x={530} y={83} tone="sc-t-section">Runtimes</Words>
        <Words x={658} y={83} tone="sc-t-section">Disk</Words>
        <Words x={740} y={83} tone="sc-t-section">State</Words>
        <Spot className="sc-m-head" box={{ x: 260, y: 118, width: 588, height: 1 }} />
      </div>
      <div className="sc-m-layer" data-n="left.empty">
        <Words x={268} y={128} name="empty.words" tone="sc-t-faint">None of yours yet.</Words>
      </div>
      <Words x={268} y={128} name="yours" tone="sc-t-section">Yours 1</Words>
      <Spot className="sc-m-row" name="row" box={{ x: 256, y: 150, width: 592, height: 44 }}>
        <span className="sc-m-glow" data-n="row.glow" />
        <Words x={12} y={12}>
          <span className="sc-t-strong">{NAME}</span>
          <span className="sc-m-dot">
            <span data-n="dot.off" />
            <span data-n="dot.on" />
            <span data-n="dot.ripple" />
          </span>
        </Words>
        <Spot className="sc-m-runtime" name="row.claude" box={{ x: 274, y: 12 }}>
          <AgentGlyph agent="claude" size={20} />
        </Spot>
        <Spot className="sc-m-runtime" name="row.codex" box={{ x: 302, y: 12 }}>
          <AgentGlyph agent="codex" size={20} />
        </Spot>
        <Words x={484} y={12} name="row.waiting" tone="sc-t-muted">Not set up yet</Words>
        <Words x={484} y={12} name="row.online" tone="sc-m-online">Online</Words>
      </Spot>
      <div className="sc-m-layer" data-n="others">
        <Words x={268} y={152} name="left.others" tone="sc-t-section">Others in this workspace 1</Words>
        <Spot className="sc-m-other" box={{ x: 256, y: 174, width: 592, height: 44 }}>
          <Words x={12} y={12} name="left.mira">
            <span className="sc-t-strong">mira-mbp</span>
            <span className="sc-t-muted">Mira’s</span>
          </Words>
          <Spot className="sc-m-agent" box={{ x: 274, y: 12 }}>
            <AgentGlyph agent="claude" size={20} />
          </Spot>
          <Words x={484} y={12} tone="sc-t-strong">Online</Words>
        </Spot>
      </div>
    </>
  );
}

function Dialog(): ReactNode {
  return (
    <div className="sc-t-layer sc-m-hidden" data-n="dialog">
      <div className="sc-t-layer" data-n="first">
        <Spot className="sc-m-dialog" box={{ x: 368, y: 130, width: 400, height: 193 }} />
        <div className="sc-t-layer" data-n="dialog.words">
          <Words x={384} y={143} tone="sc-m-title">Add a machine</Words>
          <Spot className="sc-m-close" box={{ x: 736, y: 144 }}><X size={16} /></Spot>
          <Words x={384} y={196} tone="sc-t-section">Machine name</Words>
          <Spot className="sc-m-name" box={{ x: 500, y: 196, width: 252, height: 20 }}>
            <span className="sc-m-hint" data-n="machine.hint">Name this machine…</span>
            {Array.from({ length: NAME.length + 1 }, (_, count) => (
              <span key={count} className="sc-m-word" data-n={`machine.word${count}`}>
                {NAME.slice(0, count)}
                <i className="sc-m-bar" data-n={`machine.bar${count}`} />
              </span>
            ))}
          </Spot>
          <Button name="get" tone="act" waits box={{ x: 384, y: 271, width: 368, height: 36 }} words="Get the command" />
        </div>
      </div>
      <div className="sc-m-dialog sc-m-setup sc-m-hidden" data-n="second">
        <div className="sc-m-held" data-n="dialog.setup">
          <span className="sc-m-title">Set up Studio</span>
          <span className="sc-m-close">
            <X size={16} />
          </span>
          <span>Run this on the macOS or Linux computer.</span>
          <div className="sc-m-pre">
            <span className="sc-melt">{COMMAND}</span>
          </div>
          <div className="sc-m-acts">
            <span className="sc-m-copy" data-n="copy.press">
              <span className="sc-wash" data-n="copy.hover" />
              <Copy size={13} />
              <span>Copy</span>
            </span>
            <span className="sc-m-once">Single use, good until 14:00. Shown once.</span>
          </div>
          <div className="sc-m-acts sc-m-wait">
            <span className="sc-m-spinner" data-n="spinner" />
            <span>Waiting for it…</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function World(): ReactNode {
  return (
    <>
      <TeamSide active="machines" />
      <div className="sc-m-layer" data-n="left">
        <Words x={268} y={36} tone="sc-t-strong">Machines</Words>
      </div>
      <Spot className="sc-m-plus" name="plus.press" box={{ x: 872, y: 31, width: 32, height: 32 }}>
        <span className="sc-wash sc-m-down" data-n="plus.down" />
        <span className="sc-wash" data-n="plus.hover" />
        <Plus size={20} />
      </Spot>
      <div className="sc-m-layer" data-n="list">
        <Table />
      </div>
      <Spot className="sc-m-term" name="terminal" box={{ x: 312, y: 206, width: 480, height: 122 }}>
        <span className="sc-m-lights">
          <i />
          <i />
          <i />
        </span>
        <span className="sc-m-typed sc-melt" data-n="term.command">
          <b>$</b> {COMMAND}
        </span>
        <span className="sc-m-caret" data-n="term.caret" />
        {LINES.map((line, index) => (
          <span key={line} className="sc-m-line" data-n={`term.line${index}`}>
            {line}
          </span>
        ))}
      </Spot>
      <Scrim />
      <Dialog />
      <Spot className="sc-m-toast" name="toast" box={{ x: 598, y: 304, width: 180, height: 30 }}>
        <Check size={14} />
        <span>Command copied</span>
      </Spot>
    </>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
