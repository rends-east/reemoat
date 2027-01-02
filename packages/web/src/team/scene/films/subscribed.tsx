import { Bell, Search } from "lucide-react";
import type { ReactNode } from "react";
import { StatusMark } from "../../parts";
import { ViewHead } from "../compose";
import { PageEdges } from "../pageEdges";
import { BoardColumn, CARD, CardText, Count } from "../parts/board";
import { Face, place } from "../parts/pieces";
import type { Film } from "../Scene";
import { Busy } from "./paper";
import { BUTTON, COLUMN_X, frameAt, LENGTH, MENU, stillFrame, TOP } from "./subscribed.data";
import "./paper.css";
import "./subscribed.css";

const TASKS = [
  { id: "task1", key: "WEB-7", title: "Fix the sign-in page", status: "in_progress" },
  { id: "task2", key: "WEB-8", title: "Add a pricing page", status: "todo" },
  { id: "task3", key: "WEB-9", title: "Speed up the search", status: "todo" },
] as const;

function World(): ReactNode {
  return (
    <>
      <ViewHead title="Subscribed" />
      <span className="sc-nothing" data-n="nothing">
        Follow the tasks you care about
      </span>
      <div className="sc-button sc-act sc-follow" data-n="follow" style={place(BUTTON)}>
        <div className="sc-wash sc-act-hover" data-n="follow.hover" />
        <Bell size={14} />
        <span>Follow a task</span>
      </div>
      <div data-n="board">
        <BoardColumn x={COLUMN_X[0] - 8} y={TOP - 46} height={480 - TOP + 46} status="todo" name="To do" count="0" />
        <BoardColumn x={COLUMN_X[1] - 8} y={TOP - 46} height={480 - TOP + 46} status="in_progress" name="In progress" count={<Count name="doing" values={[0, 1]} />} />
        <BoardColumn x={COLUMN_X[2] - 8} y={TOP - 46} height={480 - TOP + 46} status="in_review" name="In review" count={<Count name="review" values={[0, 1]} />} />
        <BoardColumn x={COLUMN_X[3] - 8} y={TOP - 46} height={480 - TOP + 46} status="done" name="Done" count="0" />
      </div>
      <div className="sc-card sc-followed" data-n="card" style={place({ width: CARD.width, height: CARD.height })}>
        <CardText
          id={TASKS[0].key}
          title={TASKS[0].title}
          who={
            <>
              <Face who="builder" />
              Builder
            </>
          }
        />
        <span className="sc-status" data-n="card.working">
          <Busy name="busy" x={0} y={0} />
          Working
        </span>
        <span className="sc-unread" data-n="pink" />
      </div>
      <PageEdges />
      <div className="sc-menu" data-n="menu" style={place(MENU)}>
        <div className="sc-row sc-find">
          <Search size={14} />
          <span>Search</span>
        </div>
        {TASKS.map((task) => (
          <div key={task.id} className="sc-row" data-n={`press.${task.id}`}>
            <div className="sc-wash" data-n={`row.${task.id}`} />
            <StatusMark status={task.status} size={13} />
            <span className="sc-find-title">{task.title}</span>
            <span className="sc-find-key">{task.key}</span>
          </div>
        ))}
      </div>
    </>
  );
}

const film: Film = { length: LENGTH, frameAt, stillFrame, World };
export default film;
