import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, FIELD } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { ConfirmAct } from "../settings/kit";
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
    <div>
      {repos.length === 0 ? (
        <p className="mb-2 text-sm text-muted">No repositories yet.</p>
      ) : (
        <ul className="mb-2 divide-y divide-edge rounded-lg border border-edge bg-surface">
          {repos.map((repo, at) => (
            <Row key={repo.url} repo={repo} writes={writes} onEdit={() => setEditing(at)} onRemove={() => remove(at)} />
          ))}
        </ul>
      )}
      {writes && (
        <Button size="sm" tone="ghost" onClick={() => setEditing("new")}>
          <Plus size={13} aria-hidden />
          Add repository
        </Button>
      )}
      {editing !== null && <RepoForm workspace={workspace} at={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Row({ repo, writes, onEdit, onRemove }: { repo: Repo; writes: boolean; onEdit: () => void; onRemove: () => Promise<void> }): ReactNode {
  const [asking, setAsking] = useState(false);
  const more = [repo.description ?? "", repo.sparsePaths === undefined ? "" : `only ${repo.sparsePaths.join(", ")}`].filter((one) => one !== "");
  return (
    <li className="group/row relative flex flex-wrap items-center gap-x-1 px-3 py-2 pr-12 hover:bg-raised/60 focus-within:bg-raised/60">
      <div className="min-w-0 flex-1">
        <p className="text-sm wrap-anywhere">
          <Outside url={repo.url}>{repo.url}</Outside>
        </p>
        {more.length > 0 && <p className="text-xs text-muted wrap-anywhere">{more.join(" · ")}</p>}
      </div>
      {writes && (
        <RowActions
          label={`Actions for ${repo.url}`}
          items={[
            { kind: "act", label: "Edit…", onPick: onEdit },
            { kind: "line" },
            { kind: "act", label: "Remove…", danger: true, onPick: () => setAsking(true) },
          ]}
        />
      )}
      {asking && <ConfirmAct title="Remove it from the list?" words={repo.url} act="Remove" icon={X} onAct={() => void onRemove()} onClose={() => setAsking(false)} />}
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
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="primary" disabled={busy} onClick={() => void save()}>Save</Button>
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
