import { useState, type ReactNode } from "react";
import { Calendar } from "./Calendar.js";
import { dayText, todayOf, type Span, type SpanSide } from "./days.js";
import { Tabs } from "./Tabs.js";

const NAME: Record<SpanSide, string> = { start: "Start", due: "Due" };

export function DaySpan({
  start,
  due,
  side = "start",
  mixed,
  today,
  onPick,
}: {
  start: string | null;
  due: string | null;
  side?: SpanSide;
  mixed?: Partial<Record<SpanSide, boolean>> | undefined;
  today?: string;
  onPick: (side: SpanSide, day: string | null) => void;
}): ReactNode {
  const [tab, setTab] = useState(side);
  const now = today ?? todayOf(new Date());
  const held: Span = { start, due };
  const other: SpanSide = tab === "start" ? "due" : "start";
  return (
    <div
      className="w-77 max-w-full shrink-0"
      data-day-span=""
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") event.stopPropagation();
      }}
    >
      <div className="pb-2">
        <Tabs
          label="Which date"
          items={(["start", "due"] as const).map((one) => {
            const day = held[one];
            return { value: one, label: day === null ? NAME[one] : `${NAME[one]} ${dayText(day, now)}` };
          })}
          value={tab}
          onChange={setTab}
        />
      </div>
      <Calendar
        value={held[tab]}
        range={held}
        clearable={mixed?.[tab] === true}
        today={now}
        onPick={(day) => {
          onPick(tab, day);
          if (day !== null && held[other] === null && mixed?.[other] !== true) setTab(other);
        }}
      />
    </div>
  );
}
