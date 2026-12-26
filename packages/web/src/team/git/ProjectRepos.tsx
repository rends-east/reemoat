import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Empty, FIELD, IconButton, Skeleton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { AREA, Labelled } from "../automation/Fields";
import { useApp } from "../context";
import { Modal } from "../parts";
import { Section } from "../people/TeamPage";
import { useGit } from "./hooks";
import { Outside } from "./Marks";
import { refusalWords, resourceBody, resourceDraft, type ResourceDraft } from "./model";
import type { Resource } from "./types";

export function ProjectRepos({ projectId }: { projectId: string }): ReactNode {
  const { store, state } = useApp();
  const git = useGit();
  const [editing, setEditing] = useState<Resource | "new" | null>(null);
  const list = git.resources.get(projectId);
  useEffect(() => void store.git.loadResources(projectId), [store, projectId, git.epoch]);
  const remove = async (id: string): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      await store.client.git.deleteResource(w, projectId, id);
      await store.git.loadResources(projectId);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
  };

  return (
    <Section title="Repositories">
      {list === undefined ? (
        <Skeleton rows={1} />
      ) : list === "failed" ? (
        <Empty failed action={<Button size="sm" onClick={() => void store.git.loadResources(projectId)}>Retry</Button>}>The repositories did not load.</Empty>
      ) : (
        <>
          {list.length === 0 ? (
            <p className="mb-2 text-sm text-muted">None of its own: agents are told of the workspace's.</p>
          ) : (
            <ul className="mb-2 divide-y divide-edge rounded-lg border border-edge">
              {list.map((one) => (
                <Row key={one.id} resource={one} onEdit={() => setEditing(one)} onRemove={() => remove(one.id)} />
              ))}
            </ul>
          )}
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus size={13} aria-hidden />
            Add repository
          </Button>
        </>
      )}
      {editing !== null && <ResourceForm projectId={projectId} old={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}

function Row({ resource, onEdit, onRemove }: { resource: Resource; onEdit: () => void; onRemove: () => Promise<void> }): ReactNode {
  const [armed, setArmed] = useState(false);
  const more = [
    resource.label ?? "",
    resource.ref === null ? "" : `at ${resource.ref}`,
    resource.defaultBranch === null ? "" : `default branch ${resource.defaultBranch}`,
    resource.sparsePaths === null ? "" : `only ${resource.sparsePaths.join(", ")}`,
  ].filter((one) => one !== "");
  return (
    <li className="flex flex-wrap items-center gap-x-1 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm wrap-anywhere">
          <Outside url={resource.url}>{resource.url}</Outside>
        </p>
        {more.length > 0 && <p className="text-xs text-muted wrap-anywhere">{more.join(" · ")}</p>}
      </div>
      {!armed && <IconButton icon={Pencil} label={`Edit ${resource.url}`} size="sm" onClick={onEdit} />}
      <TwoStep
        armed={armed}
        onArm={setArmed}
        question="Remove this repository?"
        act={{ label: "Remove", danger: true, icon: Trash2 }}
        onAct={onRemove}
        rest={<IconButton icon={Trash2} label={`Remove ${resource.url}`} size="sm" onClick={() => setArmed(true)} />}
        className={armed ? "basis-full" : ""}
      />
    </li>
  );
}

function ResourceForm({ projectId, old, onClose }: { projectId: string; old: Resource | null; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [draft, setDraft] = useState<ResourceDraft>(() => resourceDraft(old));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    const body = resourceBody(draft);
    if (typeof body === "string") return setError(body);
    setBusy(true);
    setError(null);
    try {
      if (old === null) await store.client.git.addResource(w, projectId, body);
      else await store.client.git.changeResource(w, projectId, old.id, body);
      void store.git.loadResources(projectId);
      onClose();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    }
  };
  const field = (key: keyof ResourceDraft, label: string, hint?: string): ReactNode => (
    <Labelled label={label} hint={hint}>
      {(id) => <input {...VERBATIM_FIELD} id={id} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}
    </Labelled>
  );
  return (
    <Modal
      title={old === null ? "Add repository" : "Edit repository"}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="primary" disabled={busy} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {field("url", "Address", "http, https or SSH.")}
        {field("label", "What it is")}
        {field("ref", "Ref", "A branch, tag or commit to work at.")}
        {field("defaultBranch", "Default branch")}
        <Labelled label="Only these folders" hint="One a line. Empty for the whole repository.">
          {(id) => <textarea {...VERBATIM_FIELD} id={id} rows={2} value={draft.paths} onChange={(event) => setDraft({ ...draft, paths: event.target.value })} className={AREA} />}
        </Labelled>
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
