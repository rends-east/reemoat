import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Form, FormGroup, FormRow, Input, ListRow, Stack, Text, TextArea } from "@reemoat/ui";
import { Button, Empty, Skeleton, TwoStep } from "../../ui/bits";
import { IconButton } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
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
        <FormGroup>
          {list.length === 0 && <FormRow label={<Text tone="muted" wrap>None of its own: agents are told of the workspace's.</Text>} />}
          {list.map((one) => (
            <Row key={one.id} resource={one} onEdit={() => setEditing(one)} onRemove={() => remove(one.id)} />
          ))}
          <FormRow kind="act" label="Add repository" onPress={() => setEditing("new")} />
        </FormGroup>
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
    <ListRow title={<Outside url={resource.url}>{resource.url}</Outside>} {...(more.length > 0 && { note: more.join(" · ") })}>
      {!armed && <IconButton icon={Pencil} label={`Edit ${resource.url}`} onClick={onEdit} />}
      <TwoStep
        armed={armed}
        onArm={setArmed}
        question="Remove this repository?"
        act={{ label: "Remove", danger: true, icon: Trash2 }}
        onAct={onRemove}
        rest={<IconButton icon={Trash2} label={`Remove ${resource.url}`} onClick={() => setArmed(true)} />}
        className={armed ? "basis-full" : ""}
      />
    </ListRow>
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
    <FormGroup {...(hint !== undefined && { note: hint })}>
      <FormRow label={label} field={<Input bare verbatim label={label} value={draft[key]} onChange={(next) => setDraft({ ...draft, [key]: next })} />} />
    </FormGroup>
  );
  return (
    <Modal
      title={old === null ? "Add repository" : "Edit repository"}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="finish" disabled={busy} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <Form onSubmit={() => void save()}>
        <Stack gap="s">
          {field("url", "Address", "http, https or SSH.")}
          {field("label", "What it is")}
          {field("ref", "Ref", "A branch, tag or commit to work at.")}
          {field("defaultBranch", "Default branch")}
          <FormGroup note="One a line. Empty for the whole repository.">
            <FormRow label="Only these folders" long field={<TextArea bare verbatim label="Only these folders" rows={2} value={draft.paths} onChange={(paths) => setDraft({ ...draft, paths })} />} />
          </FormGroup>
          {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        </Stack>
      </Form>
    </Modal>
  );
}
