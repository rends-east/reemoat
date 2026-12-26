import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, FIELD, IconButton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { AREA, Labelled } from "../automation/Fields";
import { useApp } from "../context";
import { Modal } from "../parts";
import type { Workspace } from "../types";
import { Outside } from "./Marks";
import { repoDraft, reposWith, type RepoDraft } from "./model";
import { saveCode } from "./save";
import type { Repo } from "./types";

export function RepoList({ workspace, writes }: { workspace: Workspace; writes: boolean }): ReactNode {
  const { store } = useApp();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const repos = workspace.repos ?? [];
  const remove = async (at: number): Promise<void> => {
    const error = await saveCode(store, workspace.id, { repos: repos.filter((_, index) => index !== at) });
    if (error !== null) toast("error", error);
  };
  return (
    <div className="mb-4">
      <h3 className="mb-1 text-sm font-semibold">Repositories</h3>
      <p className="mb-2 text-xs text-muted">Agents are told of these unless a project names its own. Nothing is cloned.</p>
      {repos.length === 0 ? (
        <p className="mb-2 text-sm text-muted">None listed.</p>
      ) : (
        <ul className="mb-2 divide-y divide-edge rounded-lg border border-edge">
          {repos.map((repo, at) => (
            <Row key={repo.url} repo={repo} writes={writes} onEdit={() => setEditing(at)} onRemove={() => remove(at)} />
          ))}
        </ul>
      )}
      {writes && (
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus size={13} aria-hidden />
          Add repository
        </Button>
      )}
      {editing !== null && <RepoForm workspace={workspace} at={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Row({ repo, writes, onEdit, onRemove }: { repo: Repo; writes: boolean; onEdit: () => void; onRemove: () => Promise<void> }): ReactNode {
  const [armed, setArmed] = useState(false);
  const more = [repo.description ?? "", repo.sparsePaths === undefined ? "" : `only ${repo.sparsePaths.join(", ")}`].filter((one) => one !== "");
  return (
    <li className="flex flex-wrap items-center gap-x-1 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm wrap-anywhere">
          <Outside url={repo.url}>{repo.url}</Outside>
        </p>
        {more.length > 0 && <p className="text-xs text-muted wrap-anywhere">{more.join(" · ")}</p>}
      </div>
      {writes && !armed && <IconButton icon={Pencil} label={`Edit ${repo.url}`} size="sm" onClick={onEdit} />}
      {writes && (
        <TwoStep
          armed={armed}
          onArm={setArmed}
          question="Remove it from the list?"
          act={{ label: "Remove", danger: true, icon: Trash2 }}
          onAct={onRemove}
          rest={<IconButton icon={Trash2} label={`Remove ${repo.url}`} size="sm" onClick={() => setArmed(true)} />}
          className={armed ? "basis-full" : ""}
        />
      )}
    </li>
  );
}

function RepoForm({ workspace, at, onClose }: { workspace: Workspace; at: number | null; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const repos = workspace.repos ?? [];
  const [draft, setDraft] = useState<RepoDraft>(() => repoDraft(at === null ? null : (repos[at] ?? null)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    if (busy) return;
    const next = reposWith(repos, at, draft);
    if (typeof next === "string") return setError(next);
    setBusy(true);
    setError(null);
    const refused = await saveCode(store, workspace.id, { repos: next });
    if (refused === null) return onClose();
    setBusy(false);
    setError(refused);
  };
  return (
    <Modal
      title={at === null ? "Add repository" : "Edit repository"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={busy} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Labelled label="Address" hint="http, https or SSH.">
          {(id) => <input {...VERBATIM_FIELD} id={id} value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}
        </Labelled>
        <Labelled label="What it is">
          {(id) => <input id={id} maxLength={2000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}
        </Labelled>
        <Labelled label="Only these folders" hint="One a line. Empty for the whole repository.">
          {(id) => <textarea {...VERBATIM_FIELD} id={id} rows={2} value={draft.paths} onChange={(event) => setDraft({ ...draft, paths: event.target.value })} className={AREA} />}
        </Labelled>
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
