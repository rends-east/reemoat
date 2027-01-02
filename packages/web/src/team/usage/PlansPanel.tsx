import { Stack, Tabs, useFloat } from "@reemoat/ui";
import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AgentMark } from "../../ui/AgentIcons";
import { IconButton, MENU_BOX } from "../../ui/bits";
import { useDismissible } from "../../ui/overlay";
import { useApp } from "../context";
import { usePhone } from "../hooks";
import { Modal } from "../parts";
import { href } from "../route";
import { checkedWords, planGroups, type PlanCard, type PlanGroups, type PlanSnapshot } from "./plans";
import { PlanWindows, useMinute } from "./PlansWindows";

interface PanelProps {
  plans: readonly PlanSnapshot[];
  anchor: RefObject<HTMLElement | null>;
  onClose(): void;
}

export function PlansPanel({ plans, anchor, onClose }: PanelProps): ReactNode {
  const phone = usePhone();
  if (phone) {
    return (
      <Modal title="Plan limits" onClose={onClose}>
        <Body plans={plans} onClose={onClose} />
      </Modal>
    );
  }
  return <Beside plans={plans} anchor={anchor} onClose={onClose} />;
}

function Beside({ plans, anchor, onClose }: PanelProps): ReactNode {
  const panel = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState({ left: 60, bottom: 8 });
  useDismissible("menu", onClose, true);
  useFloat(onClose);
  useLayoutEffect(() => {
    const place = (): void => {
      const box = anchor.current?.getBoundingClientRect();
      if (box !== undefined) setSpot({ left: box.right + 12, bottom: Math.max(8, window.innerHeight - box.bottom) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);
  useEffect(() => {
    panel.current?.focus();
    const outside = (event: Event): void => {
      const target = event.target as Node;
      if (panel.current?.contains(target) !== true && anchor.current?.contains(target) !== true) onClose();
    };
    window.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("pointerdown", outside);
      if (panel.current?.contains(document.activeElement) === true) anchor.current?.focus();
    };
  }, []);
  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label="Plan limits"
      tabIndex={-1}
      className={`fixed ${MENU_BOX} flex max-h-[min(40rem,calc(100dvh-1rem))] w-[23rem] max-w-[calc(100vw-5rem)] flex-col p-0! outline-none`}
      style={spot}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-edge py-1.5 pr-2 pl-3">
        <h2 className="min-w-0 flex-1 text-sm font-semibold">Plan limits</h2>
        <IconButton icon={X} label="Close" size="nav" onClick={onClose} />
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-bar-3">
        <Body plans={plans} onClose={onClose} />
      </div>
    </div>,
    document.body,
  );
}

type Tab = "mine" | "others";

function Body({ plans, onClose }: { plans: readonly PlanSnapshot[]; onClose(): void }): ReactNode {
  const { state } = useApp();
  const now = useMinute();
  const id = useId();
  const [chosen, setChosen] = useState<Tab>("mine");
  const groups = planGroups(plans, state.machines, now);
  const count = { mine: groups.mine.length, others: groups.offline.length + groups.shared.length };
  const both = count.mine > 0 && count.others > 0;
  const tab: Tab = both ? chosen : count.mine > 0 ? "mine" : "others";
  const shown = tab === "mine" ? groups.mine : [...groups.offline, ...groups.shared];
  const names: Record<Tab, string> = { mine: "Mine, online", others: "Others" };


  return (
    <>
      <Stack gap={both ? "s" : "xs"}>
      {both ? (
        <Tabs label="Whose machines" items={(["mine", "others"] as const).map((one) => ({ value: one, label: names[one], count: count[one] }))} value={tab} onChange={setChosen} idOf={(one) => `${id}-${one}`} />
      ) : (
        <Heading>{names[tab]}</Heading>
      )}
      <div className="grid">
        {(both ? (["mine", "others"] as const) : [tab]).map((one) => (
          <div key={one} className={`min-w-0 [grid-area:1/1] ${one === tab ? "" : "invisible"}`} {...(one === tab && { id: `${id}-panel`, ...(both && { role: "tabpanel", "aria-labelledby": `${id}-${tab}` }) })}>
            <Cards tab={one} groups={groups} now={now} onClose={onClose} />
          </div>
        ))}
      </div>
      </Stack>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
        <span>{shown.length > 0 && checkedWords(Math.max(...shown.map((card) => card.snapshot.observedAt)), now)}</span>
        <a href={href.page("team", "runtimes")} onClick={onClose} className="underline underline-offset-2 hover:text-fg">
          Manage machines
        </a>
      </div>
    </>
  );
}

const Heading = ({ children }: { children: ReactNode }): ReactNode => <h3 className="text-xs font-medium text-muted">{children}</h3>;

function Cards({ tab, groups, now, onClose }: { tab: Tab; groups: PlanGroups; now: number; onClose(): void }): ReactNode {
  const list = (cards: readonly PlanCard[]): ReactNode => (
    <ul className="flex flex-col gap-2">
      {cards.map((card) => (
        <li key={card.key} className={card.machine.online ? "" : "opacity-60"}>
          <a href={href.machine(card.machine.id)} onClick={onClose} className="block rounded-lg px-3 py-2 bg-fill">
            <span className="flex items-center gap-2 text-sm">
              <AgentMark agent={card.snapshot.harness} size={14} />
              <span className="min-w-0 truncate">
                <span className="font-medium">{card.program}</span> <span className="text-muted">· {card.machine.name}</span>
              </span>
            </span>
            <PlanWindows snapshot={card.snapshot} now={now} />
          </a>
        </li>
      ))}
    </ul>
  );
  if (tab === "mine") return list(groups.mine);
  return (
    <Stack gap="s">
      {groups.offline.length > 0 && (
        <Stack gap="xs">
          <Heading>My machines, offline</Heading>
          {list(groups.offline)}
        </Stack>
      )}
      {groups.shared.length > 0 && (
        <Stack gap="xs">
          <Heading>Shared with the workspace</Heading>
          {list(groups.shared)}
        </Stack>
      )}
    </Stack>
  );
}
