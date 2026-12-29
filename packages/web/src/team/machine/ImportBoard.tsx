import { useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { Button, Dropdown } from "../../ui/bits";
import type { TaskSnapshot } from "../../wire";
import { useApp } from "../context";
import { HEADING, Modal, SECTION } from "../parts";
import { rightsOf } from "../roles";
import { statusName } from "../statuses";
import type { MachineDaemon } from "./daemon";
import { boardOf, bring, mapping, type Tally } from "./bring";
import { projectItems } from "../projects/picks";
import { useOrderedProjects } from "../projects/FolderTree";
import { offered } from "../projects/words";

/** Drawn only where the machine's own board answers with a task. */
export function ImportBoard({ machineId, daemon }: { machineId: string; daemon: MachineDaemon }): ReactNode {
  const { state } = useApp();
  const [tasks, setTasks] = useState<TaskSnapshot[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let gone = false;
    daemon.client
      .listTasks()
      .then((answer) => !gone && setTasks(answer.tasks))
      .catch(() => {
        // No board on it, or none this daemon keeps: nothing to bring.
      });
    return () => {
      gone = true;
    };
  }, [daemon]);
  if (tasks.length === 0 || !rightsOf(state.workspace?.role).write) return null;
  return (
    <section aria-label="This machine's board" className={SECTION}>
      <h2 className={`${HEADING} mb-2`}>This machine's board</h2>
      <p className="mb-2 text-sm text-muted">{tasks.length === 1 ? "It holds 1 task" : `It holds ${tasks.length} tasks`} of its own.</p>
      <Button size="sm" onClick={() => setOpen(true)}>Bring this board's tasks here</Button>
      {open && <Dialog machineId={machineId} daemon={daemon} tasks={tasks} onClose={() => setOpen(false)} />}
    </section>
  );
}

function Dialog({ machineId, daemon, tasks, onClose }: { machineId: string; daemon: MachineDaemon; tasks: TaskSnapshot[]; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const ordered = useOrderedProjects();
  const w = state.workspace?.id ?? "";
  // undefined while being read; a daemon with no configurable board is read by the tasks' statuses.
  const [board, setBoard] = useState<ReturnType<typeof boardOf> | undefined>(undefined);
  const [projectId, setProjectId] = useState("");
  const [done, setDone] = useState<number | null>(null);
  const [tally, setTally] = useState<Tally | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    daemon.client
      .board()
      .then((document) => !gone && setBoard(boardOf(document.text)))
      .catch(() => !gone && setBoard(null));
    return () => {
      gone = true;
    };
  }, [daemon]);

  const busy = done !== null && tally === null && error === null;
  const projects = [{ value: "", label: "No project" }, ...projectItems(offered(ordered, null))];
  const start = async (): Promise<void> => {
    setDone(0);
    setError(null);
    try {
      setTally(
        await bring({
          server: store.client,
          machine: {
            comments: async (id) => (await daemon.client.taskFeed(id)).comments,
            file: (id, fileId) => daemon.client.downloadTaskFile(id, fileId),
          },
          machineId,
          workspace: w,
          projectId: projectId === "" ? null : projectId,
          tasks,
          board: board ?? null,
          words: errorText,
          progress: setDone,
        }),
      );
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  return (
    <Modal title="Bring this board's tasks here" onClose={busy ? () => {} : onClose}>
      {tally !== null ? (
        <div role="status">
          <p className="text-sm">
            {tally.came} came, {tally.there} were here already, {tally.failed.length} {tally.failed.length === 1 ? "thing" : "things"} failed.
          </p>
          <ul className="mt-2 text-xs text-danger">
            {tally.failed.map((one, at) => (
              <li key={at} className="wrap-anywhere">
                {one.title}: {one.why}
              </li>
            ))}
          </ul>
          <Button size="sm" tone="primary" className="mt-3" onClick={onClose}>Close</Button>
        </div>
      ) : (
        <>
          <p className="mb-2 text-sm">{tasks.length === 1 ? "1 task" : `${tasks.length} tasks`}. Nobody is assigned, nothing starts, and nothing on the machine changes.</p>
          {board !== undefined && (
            <ul className="mb-3 divide-y divide-edge rounded-lg bg-surface text-xs">
              {mapping(tasks, board).map((one) => (
                <li key={`${one.column} ${one.status}`} className="flex gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {one.column} ({one.count})
                  </span>
                  <span className="text-muted">{statusName(state.statuses, one.status)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mb-3 flex items-center gap-2 text-sm">
            <span>Project</span>
            <Dropdown variant="chip" label="Project" items={projects} value={projectId} onChange={setProjectId} disabled={busy} trigger={<span className="text-xs">{projects.find((one) => one.value === projectId)?.label}</span>} />
          </div>
          {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
          {busy ? (
            <p role="status" className="text-sm text-muted">
              Bringing {done} of {tasks.length}…
            </p>
          ) : (
            <Button size="sm" tone="primary" disabled={board === undefined} onClick={() => void start()}>Start</Button>
          )}
        </>
      )}
    </Modal>
  );
}
