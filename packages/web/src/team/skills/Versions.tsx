import { useEffect, useState, type ReactNode } from "react";
import { Button, Skeleton, tabPill, TwoStep } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { ago, Modal } from "../parts";
import { Changes } from "./Changes";
import { changes, refusalWords } from "./model";
import type { SkillFull, SkillSnapshot, SkillVersion } from "./types";

const ACTION: Record<SkillVersion["action"], string> = { create: "Created", import: "Imported", update: "Edited", refresh: "Refreshed", restore: "Restored" };

export function Versions({ skill, restored, onClose }: { skill: SkillFull; restored: (next: SkillFull) => void; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const w = state.workspace?.id ?? "";
  const [versions, setVersions] = useState<SkillVersion[] | null>(null);
  const [chosen, setChosen] = useState<(SkillVersion & SkillSnapshot) | null>(null);
  const [differences, setDifferences] = useState(true);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const failed = (cause: unknown): void => setError(refusalWords(cause));

  useEffect(() => void store.client.skills.versions(w, skill.id).then(setVersions, failed), [store, w, skill.id, skill.revision]);
  const show = (n: number): void => {
    setArmed(false);
    store.client.skills.version(w, skill.id, n).then(setChosen, failed);
  };

  return (
    <Modal title="History" onClose={onClose} wide>
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {versions === null ? (
        error === null && <Skeleton rows={4} />
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row">
          <ul className="shrink-0 sm:w-56">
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
                    {one.from !== null && ` from version ${one.from}`} · {names.person(one.by)}
                  </span>
                  <span className="block text-2xs text-faint">
                    Version {one.number} · {ago(one.at)}
                    {one.number === versions[0]?.number && " · the present one"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {chosen !== null && (
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <div role="group" aria-label="What to show" className="flex flex-1 flex-wrap gap-1">
                  <button type="button" aria-pressed={differences} onClick={() => setDifferences(true)} className={tabPill(differences)}>Differences from now</button>
                  <button type="button" aria-pressed={!differences} onClick={() => setDifferences(false)} className={tabPill(!differences)}>The whole version</button>
                </div>
                {skill.may.change && chosen.number !== versions[0]?.number && (
                  <TwoStep
                    armed={armed}
                    onArm={setArmed}
                    question="Put this version back? It becomes a new version."
                    act={{ label: "Restore" }}
                    onAct={async () => {
                      try {
                        restored(await store.client.skills.restore(w, skill.id, chosen.number));
                        void store.loadSkills();
                        onClose();
                      } catch (cause) {
                        failed(cause);
                      }
                    }}
                    rest={<Button size="sm" onClick={() => setArmed(true)}>Restore this version</Button>}
                  />
                )}
              </div>
              {differences && <p className="mb-2 text-xs text-muted">What restoring this version would change.</p>}
              <Changes changes={differences ? changes(skill, chosen) : changes(null, chosen)} first={!differences} />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
