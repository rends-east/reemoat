import { CalendarDays, Clock } from "lucide-react";
import type { ReactNode } from "react";
import { SuggestMenu, type Suggestion } from "@reemoat/ui";
import { wakeWords } from "../inbox";
import { parseWhen, snoozeChoices } from "./when";

/** The one menu everything snoozes by: typed words or an offered moment, then a time of one's own. */
export function SnoozeMenu({ from, onPick, onOwnTime, onClose }: { from: Element; onPick: (until: number) => void; onOwnTime: () => void; onClose: () => void }): ReactNode {
  const suggest = (query: string): { understood: boolean; rows: Suggestion[] } => {
    const now = Date.now();
    const row = (label: string, at: number): Suggestion => ({ label, value: wakeWords(at), icon: Clock, onPick: () => onPick(at) });
    const own: Suggestion = { label: "Pick a time…", icon: CalendarDays, onPick: onOwnTime };
    if (query.trim() === "") return { understood: true, rows: [...snoozeChoices(now).map((one) => row(one.label, one.at)), own] };
    const at = parseWhen(query, now);
    return at === null ? { understood: false, rows: [own] } : { understood: true, rows: [row(query.trim(), at), own] };
  };
  return <SuggestMenu anchor={{ current: from }} label="Snooze" placeholder="monday, fri 3pm, 2 days…" suggest={suggest} none="No such time" onClose={onClose} />;
}
