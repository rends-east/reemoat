import { useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { Button, Skeleton, TwoStep } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { ago, Modal } from "../parts";
import { href } from "../route";
import { actorName } from "../talk";
import { titled } from "./model";
import { Rendered } from "./Rendered";
import type { DocSession } from "./save";
import type { DocVersion } from "./types";

const ACTION = { create: "Created", edit: "Edited", restore: "Restored" } as const;

export function History({ docId, session, onClose }: { docId: string; session: DocSession; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const w = state.workspace?.id ?? "";
  const [versions, setVersions] = useState<DocVersion[] | null>(null);
  const [chosen, setChosen] = useState<DocVersion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    void session
      .flush()
      .then(() => store.client.docs.versions(w, docId))
      .then(setVersions, (cause) => setError(errorText(cause)));
  }, [store, w, docId, session]);

  const show = (n: number): void => {
    setArmed(false);
    store.client.docs.version(w, docId, n).then(setChosen, (cause) => setError(errorText(cause)));
  };

  const restore = async (n: number): Promise<void> => {
    await session.flush();
    if (session.dirty || session.copies.length > 0) return setError("Your last changes are not saved yet. Save or discard them first.");
    const done = await store.docs.act(async () => {
      await store.client.docs.patch(w, docId, { baseRevision: session.base.revision, restore: n });
    });
    await session.refresh();
    if (done) onClose();
  };

  return (
    <Modal title="History" onClose={onClose} wide>
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {versions === null ? (
        error === null && <Skeleton rows={4} />
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row">
          <ul className="shrink-0 sm:w-64">
            {versions.map((one) => (
              <li key={one.number}>
                <button
                  type="button"
                  aria-current={chosen?.number === one.number}
                  onClick={() => show(one.number)}
                  className={`tap mb-0.5 block min-h-11 w-full rounded-md px-2 py-1 text-left ${chosen?.number === one.number ? "bg-raised" : "hover:bg-raised/60"}`}
                >
                  <span className="block text-sm">
                    {ACTION[one.action]}
                    {one.from !== null && ` from version ${one.from}`} · {actorName(one.by, names)}
                  </span>
                  <span className="block truncate text-2xs text-faint">
                    Version {one.number} · {ago(one.updatedAt)}
                    {one.contributors.length > 0 && ` · with ${one.contributors.map((who) => actorName(who, names)).join(", ")}`}
                  </span>
                  {one.message !== null && <span className="block truncate text-2xs text-muted">{one.message}</span>}
                </button>
              </li>
            ))}
          </ul>
          {chosen !== null && (
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 flex-1 truncate text-base font-semibold">{titled(chosen.title)}</h3>
                {chosen.taskId !== null && <a href={href.task(chosen.taskId)} onClick={onClose} className="text-xs underline">Its task</a>}
                {chosen.number !== versions[0]?.number && (
                  <TwoStep
                    armed={armed}
                    onArm={setArmed}
                    question="Put this version back? It becomes a new version."
                    act={{ label: "Restore" }}
                    onAct={() => restore(chosen.number)}
                    rest={<Button size="sm" onClick={() => setArmed(true)}>Restore this version</Button>}
                  />
                )}
              </div>
              <Rendered content={chosen.content ?? ""} />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
