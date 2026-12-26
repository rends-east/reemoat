import { Plus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, Icon } from "../../../ui/bits";
import { Popover } from "../../../ui/kit/Popover";
import { useApp } from "../../context";
import { assignable } from "./assignable";
import type { Agent } from "../../types";

/** The one main button: a new task for the agent, or one of today's open tasks given to it. */
export function Assign({ agent }: { agent: Agent }): ReactNode {
  const { state, ui } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const button = useRef<HTMLSpanElement | null>(null);
  const needle = query.trim().toLowerCase();
  const tasks = assignable(state.tasks, agent, query);
  const close = (): void => {
    setOpen(false);
    setQuery("");
  };
  return (
    <span ref={button} className="inline-flex">
      <Button size="sm" tone="primary" onClick={() => setOpen(!open)}>
        Assign work
      </Button>
      {open && (
        <Popover anchor={button} label={`Assign work to ${agent.name}`} align="right" width="20rem" onClose={close} initialFocus={(panel) => panel.querySelector<HTMLElement>("input")}>
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                close();
                ui.newTask({ agentId: agent.id });
              }}
              className="tap flex min-h-9 items-center gap-2 rounded-md px-2 text-left text-sm font-medium hover:bg-raised focus-visible:bg-raised"
            >
              <Icon as={Plus} size={14} />
              New task
            </button>
            <input
              type="text"
              role="searchbox"
              aria-label="Search open tasks"
              placeholder="Search open tasks"
              value={query}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  event.currentTarget.parentElement?.querySelector<HTMLElement>("[data-task]")?.focus();
                }
              }}
              className="min-h-9 w-full rounded-md border border-edge-strong bg-surface px-3 text-sm outline-none [@media(pointer:coarse)]:min-h-11"
            />
            <div className="max-h-64 overflow-y-auto" onKeyDown={(event) => {
              const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-task]"));
              const at = rows.indexOf(document.activeElement as HTMLElement);
              if (at < 0 || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
              event.preventDefault();
              if (event.key === "ArrowUp" && at === 0) event.currentTarget.parentElement?.querySelector<HTMLElement>("input")?.focus();
              else rows[at + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
            }}>
              {tasks.length === 0 && <p className="px-2 py-2 text-sm text-faint">{needle === "" ? "No other open task." : "No match"}</p>}
              {tasks.slice(0, 50).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  data-task=""
                  onClick={() => {
                    close();
                    ui.change(task, { agentId: agent.id });
                  }}
                  className="tap flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-raised focus-visible:bg-raised"
                >
                  <span className="shrink-0 text-xs text-muted tabular-nums">{task.key}</span>
                  <span className="truncate">{task.title}</span>
                </button>
              ))}
            </div>
          </div>
        </Popover>
      )}
    </span>
  );
}
