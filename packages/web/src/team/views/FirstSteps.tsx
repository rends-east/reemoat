import { Check, Circle, X } from "lucide-react";
import type { ReactNode } from "react";
import { Icon, IconButton, menuRow } from "../../ui/bits";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { go, href } from "../route";

/** What stands between somebody new and their first task; shown on the empty work page until closed. */
export function FirstSteps(): ReactNode {
  const { ui, state } = useApp();
  const [closed, setClosed] = useStored(`reemoat.team.firstSteps.${state.workspace?.id ?? ""}`, "0");
  if (closed === "1") return null;
  const mine = state.machines.filter((one) => one.mine);
  const signed = mine.some((one) => one.harnesses.length > 0);
  const steps: { words: string; done: boolean; go?: () => void }[] = [
    { words: "Make a workspace", done: true },
    { words: "Add a machine", done: mine.length > 0, go: () => go(href.addMachine) },
    { words: "Sign a coding agent in on it", done: signed, go: () => go(mine[0] === undefined ? href.page("team", "runtimes") : href.machine(mine[0].id)) },
    { words: "Make an agent", done: state.agents.some((one) => !one.archived), go: ui.newAgent },
    { words: "Give it a first task", done: state.tasks.length > 0, go: () => ui.newTask() },
  ];
  if (steps.every((one) => one.done)) return null;
  return (
    <section aria-label="First steps" className="mx-auto mb-6 w-full max-w-sm shrink-0 px-4">
      <div className="flex items-center">
        <h2 className="min-w-0 flex-1 text-xs font-semibold text-muted">First steps</h2>
        <IconButton icon={X} label="Close the first steps" size="sm" onClick={() => setClosed("1")} />
      </div>
      <ul>
        {steps.map((step) => (
          <li key={step.words}>
            <button type="button" disabled={step.done || step.go === undefined} onClick={step.go} className={`${menuRow("center")} enabled:hover:bg-raised disabled:text-muted`}>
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
