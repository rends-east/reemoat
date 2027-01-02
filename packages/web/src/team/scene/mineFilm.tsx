import type { ReactNode } from "react";
import { Unset } from "@reemoat/ui";
import { ViewHead } from "./compose";
import { COLUMN_X, mineTimes, STORIES, TITLE, TOP, type Story, type Tab } from "./films/mine.data";
import { Busy } from "./films/paper";
import { ASSIGNEE_NAME, Person, RealNewTask } from "./newTask";
import type { Assignee } from "./newTask.data";
import { PageEdges } from "./pageEdges";
import { BoardColumn, CARD, CardText, Count } from "./parts/board";
import { Face, place, Spot } from "./parts/pieces";
import type { Film } from "./Scene";
import "./films/paper.css";
import "./films/mine.css";

const TABS: readonly { key: Tab; words: string; x: number; width: number }[] = [
  { key: "any", words: "All mine", x: 20, width: 51 },
  { key: "assigned", words: "Assigned", x: 95, width: 58 },
  { key: "created", words: "Created", x: 177, width: 51 },
  { key: "involved", words: "My agents", x: 252, width: 67 },
];

function Holder({ who }: { who: Assignee | "ada" | null }): ReactNode {
  if (who === null) return <Unset label="Unassigned" />;
  return (
    <>
      {who === "ada" ? <Face who="ada" /> : <Person who={who} />}
      {who === "ada" ? "Ada" : ASSIGNEE_NAME[who]}
    </>
  );
}

function Task({ name, id, title, who, busy }: { name: string; id: string; title: string; who: Assignee | "ada" | null; busy: string | null }): ReactNode {
  return (
    <div className={name === "made" ? "sc-card sc-falling sc-made" : "sc-card sc-falling"} data-n={name} style={place({ width: CARD.width, height: CARD.height })}>
      <CardText id={id} title={title} who={<Holder who={who} />} />
      {busy !== null && (
        <span className="sc-status">
          <Busy name={busy} x={0} y={0} />
          Working
        </span>
      )}
    </div>
  );
}

function World({ story }: { story: Story }): ReactNode {
  return (
    <>
      <ViewHead title="My tasks" />
      {TABS.map((one) => (
        <Spot key={one.key} className={one.key === story.tab ? "sc-tab sc-tab-on" : "sc-tab"} box={{ x: one.x, y: 79, width: one.width }}>
          {one.words}
        </Spot>
      ))}
      <BoardColumn x={COLUMN_X[0] - 8} y={TOP - 46} height={480 - TOP + 46} status="todo" name="To do" count={<Count name="todo" values={[0, 1]} />} />
      <BoardColumn x={COLUMN_X[1] - 8} y={TOP - 46} height={480 - TOP + 46} status="in_progress" name="In progress" count={<Count name="doing" values={[0, 1]} />} />
      <BoardColumn x={COLUMN_X[2] - 8} y={TOP - 46} height={480 - TOP + 46} status="in_review" name="In review" count="0" />
      <BoardColumn x={COLUMN_X[3] - 8} y={TOP - 46} height={480 - TOP + 46} status="done" name="Done" count="0" />
      <Task name="held" id="WEB-6" title="Add a pricing page" who={story.held.who} busy={story.held.working ? "busy0" : null} />
      <Task name="made" id="WEB-7" title={TITLE} who={story.pick} busy={story.column === 1 ? "busy1" : null} />
      <PageEdges />
      <RealNewTask title={TITLE} pick={story.pick} />
    </>
  );
}

export function mineFilm(tab: Tab): Film {
  const story = STORIES[tab];
  const times = mineTimes(story);
  return { ...times, World: () => <World story={story} /> };
}
