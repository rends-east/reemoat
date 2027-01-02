import { EMPTY_WIDTH } from "@reemoat/ui";
import { Check, Circle, X } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon, IconButton, menuRow } from "../../ui/bits";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { go, href } from "../route";

const EASE = "cubic-bezier(0.2, 0, 0, 1)";
const GENTLE = "cubic-bezier(0.4, 0, 0.6, 1)";
let arrived: string | null = null;

const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function FirstSteps({ over = false }: { over?: boolean }): ReactNode {
  const { ui, state } = useApp();
  const workspace = state.workspace?.id ?? "";
  const [closed, setClosed] = useStored(`reemoat.team.firstSteps.${workspace}`, "0");
  const card = useRef<HTMLElement | null>(null);
  const leaving = useRef(false);
  const mine = state.machines.filter((one) => one.mine);
  const signed = mine.some((one) => one.harnesses.length > 0);
  const steps: { words: string; done: boolean; go?: () => void }[] = [
    { words: "Make a workspace", done: true },
    { words: "Add a machine", done: mine.length > 0, go: () => go(href.addMachine) },
    { words: "Sign a coding agent in on it", done: signed, go: () => go(mine[0] === undefined ? href.page("team", "runtimes") : href.machine(mine[0].id)) },
    { words: "Make an agent", done: state.agents.some((one) => !one.archived), go: ui.newAgent },
    { words: "Give it a first task", done: state.tasks.some((one) => one.agentId !== null || (one.squadId ?? null) !== null), go: () => ui.newTask() },
  ];
  const drawn = closed !== "1" && !steps.every((one) => one.done);
  useLayoutEffect(() => {
    const element = card.current;
    if (!drawn || element === null || arrived === workspace) return;
    const timing = { delay: 200, fill: "backwards" as const };
    const fade = element.animate({ opacity: [0, 1] }, still() ? { ...timing, duration: 120 } : { ...timing, duration: 360, easing: GENTLE });
    const rise = still() ? null : element.animate({ transform: ["translateY(32px)", "none"] }, { ...timing, duration: 360, easing: EASE });
    fade.onfinish = () => void (arrived = workspace);
    return () => {
      fade.cancel();
      rise?.cancel();
    };
  }, [drawn, workspace]);
  useLayoutEffect(() => {
    const element = card.current;
    const home = element?.parentElement;
    if (!over || !drawn || element === null || home === null || home === undefined) return;
    const mark = (): void => {
      const look = getComputedStyle(element);
      home.style.setProperty("--card-room", `${look.position === "absolute" ? element.offsetHeight + parseFloat(look.bottom) : 0}px`);
    };
    const watch = new ResizeObserver(mark);
    watch.observe(element);
    watch.observe(home);
    mark();
    return () => {
      watch.disconnect();
      home.style.removeProperty("--card-room");
    };
  }, [over, drawn]);
  const close = (): void => {
    const element = card.current;
    if (element === null || leaving.current) return;
    leaving.current = true;
    const calm = still();
    const out = element.animate(calm ? { opacity: [1, 0] } : { opacity: [1, 0], transform: ["none", "translateY(16px)"] }, { duration: calm ? 120 : 160, easing: EASE, fill: "forwards" });
    out.onfinish = () => {
      leaving.current = false;
      setClosed("1");
    };
  };
  if (!drawn) return null;
  return (
    <section ref={card} aria-label="First steps" className={`shrink-0 rounded-sheet border border-edge bg-plate text-left ${over ? `${EMPTY_WIDTH} mx-4 mb-4 p-3 sm:absolute sm:inset-x-0 sm:bottom-12 sm:z-30 sm:mx-auto sm:mb-0` : "self-stretch p-3 sm:p-2"}`}>
      <div className="flex items-center">
        <h2 className="min-w-0 flex-1 pl-2 text-xs font-semibold text-muted">First steps</h2>
        <span className="-mr-2 flex">
          <IconButton icon={X} label="Close the first steps" size="chip" onClick={close} />
        </span>
      </div>
      <ul className={over ? undefined : "sm:grid sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-3"}>
        {steps.map((step) => (
          <li key={step.words}>
            <button type="button" disabled={step.done || step.go === undefined} onClick={step.go} className={`${menuRow("center")} enabled:hover:bg-hover disabled:text-muted`}>
              <Icon as={step.done ? Check : Circle} size={14} />
              <span className="min-w-0 flex-1">{step.words}</span>
              {step.done && <span className="sr-only">done</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
