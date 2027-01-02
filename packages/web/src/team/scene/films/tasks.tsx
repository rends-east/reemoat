import type { ReactNode } from "react";
import { ViewHead } from "../compose";
import { RealNewTask } from "../newTask";
import { PageEdges } from "../pageEdges";
import { BoardColumn, CARD, CardText, Count } from "../parts/board";
import { Face, place, type Who } from "../parts/pieces";
import type { Film } from "../Scene";
import { Busy } from "./paper";
import { COLUMN_X, frameAt, LENGTH, stillFrame, TITLE, TOP } from "./tasks.data";
import "./paper.css";
import "./tasks.css";

const NAMES: Record<Who, string> = { builder: "Builder", ada: "Ada", max: "Max" };

function Column({ index, status, name, count }: { index: number; status: "todo" | "in_progress" | "in_review" | "done"; name: string; count: ReactNode }): ReactNode {
  return <BoardColumn x={COLUMN_X[index]! - 8} y={TOP - 46} height={480 - TOP + 46} status={status} name={name} count={count} />;
}

function Task({ name, x, y = TOP, id, title, who, children }: { name?: string; x?: number; y?: number; id: string; title: string; who: Who; children?: ReactNode }): ReactNode {
  return (
    <div className="sc-card sc-tk-card" data-n={name} style={place({ width: CARD.width, height: CARD.height, ...(x !== undefined && { x, y }) })}>
      <CardText
        id={id}
        title={title}
        who={
          <>
            <Face who={who} />
            {NAMES[who]}
          </>
        }
      />
      {children}
    </div>
  );
}

function Working({ name, busy }: { name?: string; busy: string }): ReactNode {
  return (
    <span className="sc-status" data-n={name}>
      <Busy name={busy} x={0} y={0} />
      Working
    </span>
  );
}

function World(): ReactNode {
  return (
    <>
      <ViewHead title="All tasks" />
      <Column index={0} status="todo" name="To do" count="1" />
      <Column index={1} status="in_progress" name="In progress" count={<Count name="doing" values={[1, 2]} />} />
      <Column index={2} status="in_review" name="In review" count={<Count name="review" values={[1, 2]} />} />
      <Column index={3} status="done" name="Done" count="2" />
      <Task x={COLUMN_X[0]} id="WEB-6" title="Update the docs" who="max" />
      <Task name="doing.card" id="WEB-5" title="Speed up the search" who="ada">
        <Working busy="busy0" />
      </Task>
      <Task name="review.card" id="WEB-4" title="Add a pricing page" who="builder" />
      <Task x={COLUMN_X[3]} id="WEB-3" title="Write the readme" who="ada" />
      <Task x={COLUMN_X[3]} y={TOP + 99} id="WEB-2" title="Set up the project" who="max" />
      <Task name="made" id="WEB-7" title={TITLE} who="builder">
        <Working name="made.working" busy="busy1" />
        <span className="sc-pink" data-n="made.pink" />
      </Task>
      <PageEdges />
      <RealNewTask title={TITLE} pick="builder" />
    </>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
