import { AlarmClock, AlarmClockOff } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../../ui/bits";
import type { Task } from "../types";

const WAKE_WORD = { planned: "A wake-up is set", paused: "A wake-up is paused" } as const;

export function WakeMark({ wakeup }: { wakeup: Task["wakeup"] }): ReactNode {
  if (wakeup == null) return null;
  return (
    <span className="relative inline-flex shrink-0" title={WAKE_WORD[wakeup]}>
      <Icon as={wakeup === "planned" ? AlarmClock : AlarmClockOff} size={12} className={wakeup === "planned" ? "text-muted" : "text-danger"} />
      <span className="sr-only">{WAKE_WORD[wakeup]}</span>
    </span>
  );
}
