import type { ReactNode } from "react";
import { ViewHead } from "../compose";
import { RealNewTask } from "../newTask";
import { PageEdges } from "../pageEdges";
import { BoardColumn, CARD, CardText, Count } from "../parts/board";
import { Face, place } from "../parts/pieces";
import type { Film } from "../Scene";
import { Busy } from "./paper";
import { COLUMN_X, frameAt, LENGTH, stillFrame, TITLE, TOP } from "./working.data";
import "./paper.css";
import "./working.css";

const CARDS = [
  { name: "held", busy: "busy0", id: "WEB-6", title: "Add a pricing page", who: "ada" },
  { name: "made", busy: "busy1", id: "WEB-7", title: TITLE, who: "builder" },
] as const;

function World(): ReactNode {
  return (
    <>
      <ViewHead title="Working now" />
      <BoardColumn x={COLUMN_X[0] - 8} y={TOP - 46} height={480 - TOP + 46} status="todo" name="To do" count="0" />
      <BoardColumn x={COLUMN_X[1] - 8} y={TOP - 46} height={480 - TOP + 46} status="in_progress" name="In progress" count={<Count name="doing" values={[1, 2]} />} />
      <BoardColumn x={COLUMN_X[2] - 8} y={TOP - 46} height={480 - TOP + 46} status="in_review" name="In review" count="0" />
      <BoardColumn x={COLUMN_X[3] - 8} y={TOP - 46} height={480 - TOP + 46} status="done" name="Done" count="0" />
      {CARDS.map((card) => (
        <div key={card.name} className="sc-card sc-run" data-n={card.name} style={place({ width: CARD.width, height: CARD.height })}>
          <CardText
            id={card.id}
            title={card.title}
            who={
              <>
                <Face who={card.who} />
                {card.who === "builder" ? "Builder" : "Ada"}
              </>
            }
          />
          <span className="sc-status">
            <Busy name={card.busy} x={0} y={0} />
            Working
          </span>
        </div>
      ))}
      <PageEdges />
      <RealNewTask title={TITLE} pick="builder" />
    </>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
