import { ArrowUp, ChevronRight, Folder, GitBranch } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { Button, FIELD, Icon, Spinner, tabPill } from "../../ui/bits";
import { FormRow, Input, QuietPick } from "@reemoat/ui";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import { Modal } from "../parts";
import type { FolderEntry } from "./api";
import { homeLike } from "./model";
import { folderChips, shortPath } from "./new/steps";

interface Roots {
  roots: string[];
  recent: string[];
}

/** Where the person's own machine starts browsing and the folders it ran in lately; null while it is not asked or has not answered. */
export function useRoots(machineId: string): Roots | null {
  const { store, state } = useApp();
  const machine = state.machines.find((one) => one.id === machineId);
  const asked = machine?.mine === true && machine.online;
  const [held, setHeld] = useState<{ machineId: string; roots: Roots } | null>(null);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    store.client.agent.folders(machineId, null, store.client.sessions).then(
      (answer) => live && answer.path === null && setHeld({ machineId, roots: { roots: answer.roots, recent: answer.recent } }),
      // The chips are an offer, and the field takes the path typed either way.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, machineId, asked]);
  return asked && held?.machineId === machineId ? held.roots : null;
}

export function FolderField({ machineId, value, onChange, may, label = "Folder", error = null }: { machineId: string; value: string; onChange: (path: string) => void; may: boolean; label?: string; error?: string | null }): ReactNode {
  const { state } = useApp();
  const machine = state.machines.find((one) => one.id === machineId);
  const roots = useRoots(machineId);
  const [browsing, setBrowsing] = useState(false);
  const used = state.agents.filter((one) => one.machineId === machineId && one.archived !== true).map((one) => one.cwd ?? "");
  const chips = may ? folderChips(used, roots?.recent ?? []) : [];
  const can = may && machine?.mine === true && machine.online;
  return (
    <Field label={label} error={error}>
      {({ id, describedBy }) => (
        <>
          <div className="flex items-center gap-2">
            <input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={error !== null}
              {...VERBATIM_FIELD}
              readOnly={!may}
              placeholder="/path/to/the/project"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              className={`${FIELD} min-w-0 flex-1 font-mono`}
            />
            {can && (
              <Button size="md" onClick={() => setBrowsing(true)}>
                Browse
              </Button>
            )}
          </div>
          {chips.length > 0 && (
            <div role="group" aria-label="Folders to use" className="flex flex-wrap gap-1.5">
              {chips.map((path) => (
                <button key={path} type="button" title={path} aria-pressed={value.trim() === path} onClick={() => onChange(path)} className={`${tabPill(value.trim() === path)} max-w-full truncate font-mono`}>
                  {shortPath(path)}
                </button>
              ))}
            </div>
          )}
          {browsing && <FolderBrowser machineId={machineId} machineName={machine?.name ?? "the machine"} start={value.trim()} onUse={onChange} onClose={() => setBrowsing(false)} />}
        </>
      )}
    </Field>
  );
}

/** The folder as rows of a card: the path as typed, then what the machine can add to it. */
export function FolderRows({ machineId, value, onChange, may, label = "Folder", error }: { machineId: string; value: string; onChange: (path: string) => void; may: boolean; label?: string; error?: string }): ReactNode {
  const { state } = useApp();
  const machine = state.machines.find((one) => one.id === machineId);
  const roots = useRoots(machineId);
  const [browsing, setBrowsing] = useState(false);
  const used = state.agents.filter((one) => one.machineId === machineId && one.archived !== true).map((one) => one.cwd ?? "");
  const chips = may ? folderChips(used, roots?.recent ?? []) : [];
  const can = may && machine?.mine === true && machine.online;
  return (
    <>
      <FormRow label={label} {...(error !== undefined && { error })} field={<Input bare verbatim mono label={label} disabled={!may} placeholder="/path/to/the/project" value={value} onChange={onChange} />} />
      {chips.length > 0 && (
        <FormRow label="Recent folders">
          <QuietPick label="Recent folders" value={value.trim()} items={chips.map((path) => ({ value: path, label: shortPath(path) }))} onChange={onChange} trigger={<span>Choose</span>} align="right" look="words" />
        </FormRow>
      )}
      {can && <FormRow kind="act" label="Browse the machine" onPress={() => setBrowsing(true)} />}
      {browsing && <FolderBrowser machineId={machineId} machineName={machine?.name ?? "the machine"} start={value.trim()} onUse={onChange} onClose={() => setBrowsing(false)} />}
    </>
  );
}

type Look = { phase: "loading" } | { phase: "failed"; why: string; retry: string | null } | { phase: "ready"; path: string; parent: string | null; entries: FolderEntry[] };

export function FolderBrowser({ machineId, machineName, start, onUse, onClose }: { machineId: string; machineName: string; start: string; onUse: (path: string) => void; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [look, setLook] = useState<Look>({ phase: "loading" });
  const latest = useRef(0);
  const folders = (path: string | null) => store.client.agent.folders(machineId, path, store.client.sessions);

  const open = async (path: string | null, fallback: boolean): Promise<void> => {
    const turn = (latest.current += 1);
    setLook({ phase: "loading" });
    try {
      let target = path;
      if (target === null) {
        const first = await folders(null);
        target = first.path === null ? (first.roots[0] ?? null) : null;
        if (target === null) throw new Error("This machine offers no folder to browse.");
      }
      const listed = await folders(target);
      if (turn !== latest.current) return;
      if (listed.path === null) throw new Error("The machine did not list that folder.");
      setLook({ phase: "ready", path: listed.path, parent: listed.parent, entries: listed.entries });
    } catch (cause) {
      if (turn !== latest.current) return;
      if (fallback && path !== null) return void open(null, false);
      setLook({ phase: "failed", why: errorText(cause), retry: path });
    }
  };
  useEffect(() => {
    void open(start.startsWith("/") ? start : null, true);
    return () => {
      latest.current += 1;
    };
  }, []);

  const ready = look.phase === "ready" ? look : null;
  return (
    <Modal
      title={`Choose a folder on ${machineName}`}
      onClose={onClose}
      footer={
        <Button size="sm"
          tone="primary"
          disabled={ready === null || homeLike(ready.path)}
          title={ready !== null && homeLike(ready.path) ? "Open a project's folder first" : undefined}
          onClick={() => {
            if (ready === null) return;
            onUse(ready.path);
            onClose();
          }}
        >
          Use this folder
        </Button>
      }
    >
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={ready?.parent == null} onClick={() => ready?.parent != null && void open(ready.parent, false)}>
          <Icon as={ArrowUp} size={13} />
          Up
        </Button>
        <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted" title={ready?.path}>
          {ready === null ? "" : ready.path}
        </p>
      </div>
      <div className="mt-3 min-h-40">
        {look.phase === "loading" && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
        {look.phase === "failed" && (
          <div role="alert" className="flex flex-col items-start gap-2 py-4">
            <p className="text-sm text-danger">{look.why}</p>
            <Button size="sm" onClick={() => void open(look.retry, false)}>
              Retry
            </Button>
          </div>
        )}
        {ready !== null && ready.entries.length === 0 && <p className="py-6 text-center text-sm text-muted">No folders here.</p>}
        {ready !== null && ready.entries.length > 0 && (
          <ul className="divide-y divide-edge rounded-lg bg-surface">
            {ready.entries.map((entry) => (
              <li key={entry.path}>
                <button type="button" onClick={() => void open(entry.path, false)} className="tap flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-raised">
                  <Icon as={Folder} size={16} className="text-muted" />
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  {entry.isGitRepo && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-2xs text-muted">
                      <Icon as={GitBranch} size={11} />
                      git
                    </span>
                  )}
                  <Icon as={ChevronRight} size={14} className="text-faint" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
