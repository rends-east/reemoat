import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Form, FormGroup, FormRow, Input, ListRow, SearchInput, Stack, Text, TextArea } from "@reemoat/ui";
import { Button, Empty, Skeleton, TwoStep } from "../../ui/bits";
import { IconButton } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Modal } from "../parts";
import { Section } from "../people/TeamPage";
import { BranchPick } from "../projects/BranchPick";
import { useGit } from "./hooks";
import { Outside } from "./Marks";
import { bareUrl, listedKeys, repoKey, repoName, refusalWords, resourceBody, resourceDraft, type ResourceDraft } from "./model";
import type { Repo, Resource } from "./types";

export function ProjectRepos({ projectId }: { projectId: string }): ReactNode {
  const { store, state } = useApp();
  const git = useGit();
  const [editing, setEditing] = useState<Resource | "new" | "pick" | null>(null);
  const list = git.resources.get(projectId);
  useEffect(() => void store.git.loadResources(projectId), [store, projectId, git.epoch]);
  useEffect(() => void store.git.loadInstallations(), [store, git.epoch]);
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

  const branch = async (one: Resource, ref: string | null): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      await store.client.git.changeResource(w, projectId, one.id, { type: "repo", url: one.url, label: one.label, ref, defaultBranch: one.defaultBranch, sparsePaths: one.sparsePaths });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
    await store.git.loadResources(projectId);
  };

  const own = new Set(Array.isArray(list) ? list.map((one) => repoKey(one.url) ?? one.url) : []);
  const spare = (state.workspace?.repos ?? []).filter((one) => !own.has(repoKey(one.url) ?? one.url));
  // Agents work in GitHub as the App only on the workspace's own repositories; any other is reached with the machine's git.
  const { installations } = git;
  const asApp = state.workspace?.github?.agentsAs !== "machine" && installations !== null && installations !== "failed" && installations.installations.length > 0;
  const workspaces = listedKeys(state.workspace?.repos ?? []);
  const machines = (url: string): boolean => {
    const key = repoKey(url);
    return asApp && key !== null && key.startsWith("github.com/") && !workspaces.has(key);
  };

  return (
    <Section title="Repositories">
      {list === undefined ? (
        <Skeleton rows={1} />
      ) : list === "failed" ? (
        <Empty failed action={<Button size="sm" onClick={() => void store.git.loadResources(projectId)}>Retry</Button>}>The repositories did not load.</Empty>
      ) : (
        <FormGroup>
          {/* With none of its own, its agents work in the workspace's. */}
          {list.length === 0 &&
            (state.workspace?.repos ?? []).map((one) => (
              <ListRow key={one.url} title={<span className="wrap-anywhere" title={bareUrl(one.url)}><Text tone="muted"><Outside url={bareUrl(one.url)} muted>{repoName(one.url)}</Outside></Text></span>} aside="Workspace" />
            ))}
          {list.map((one) => (
            <Row key={one.id} resource={one} machine={machines(one.url)} onBranch={(ref) => void branch(one, ref)} onEdit={() => setEditing(one)} onRemove={() => remove(one.id)} />
          ))}
          <FormRow kind="act" label="Add repository" onPress={() => setEditing(spare.length > 0 ? "pick" : "new")} />
        </FormGroup>
      )}
      {editing === "pick" && <FromWorkspace projectId={projectId} repos={spare} onAnother={() => setEditing("new")} onClose={() => setEditing(null)} />}
      {editing !== null && editing !== "pick" && <ResourceForm projectId={projectId} old={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}

/** The workspace's own list first, several at once; anything else by its address. */
function FromWorkspace({ projectId, repos, onAnother, onClose }: { projectId: string; repos: Repo[]; onAnother: () => void; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [refs, setRefs] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wanted = search.trim().toLowerCase();
  const found = repos.filter((one) => wanted === "" || `${one.url} ${one.description ?? ""}`.toLowerCase().includes(wanted));
  const toggle = (url: string): void => {
    const next = new Set(picked);
    if (!next.delete(url)) next.add(url);
    setPicked(next);
  };
  const add = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    setBusy(true);
    setError(null);
    try {
      for (const one of repos.filter((repo) => picked.has(repo.url))) {
        await store.client.git.addResource(w, projectId, { type: "repo", url: bareUrl(one.url), label: one.description ?? null, ref: refs.get(one.url) ?? null, defaultBranch: null, sparsePaths: one.sparsePaths ?? null });
      }
      onClose();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    }
    void store.git.loadResources(projectId);
  };
  return (
    <Modal
      title="Add repository"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="finish" disabled={busy || picked.size === 0} onClick={() => void add()}>{picked.size === 0 ? "Add" : `Add ${picked.size}`}</Button>
        </>
      }
    >
      <Stack gap="s">
        <SearchInput label="Search" autoFocus value={search} onChange={setSearch} />
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        <FormGroup>
          {found.map((one) => (
            <FormRow key={one.url} kind="check" marker={false} label={<span title={bareUrl(one.url)}>{repoName(one.url)}</span>} checked={picked.has(one.url)} onChange={() => toggle(one.url)} {...(picked.has(one.url) && { end: <BranchPick repo={repoName(one.url)} value={refs.get(one.url) ?? null} live onChange={(next) => setRefs(new Map(refs).set(one.url, next))} /> })} />
          ))}
          <FormRow kind="act" label="Another address…" onPress={onAnother} />
        </FormGroup>
      </Stack>
    </Modal>
  );
}

function Row({ resource, machine, onBranch, onEdit, onRemove }: { resource: Resource; machine: boolean; onBranch: (ref: string | null) => void; onEdit: () => void; onRemove: () => Promise<void> }): ReactNode {
  const [armed, setArmed] = useState(false);
  const name = repoName(resource.url);
  const more = [
    resource.sparsePaths === null ? "" : `only ${resource.sparsePaths.join(", ")}`,
    resource.label ?? "",
  ].filter((one) => one !== "");
  return (
    <ListRow title={<span className="wrap-anywhere" title={resource.url}><Outside url={resource.url}>{name}</Outside></span>} {...(more.length > 0 && { note: more.join(" · ") })} {...(machine && { aside: "Machine's git" })}>
      {!armed && <BranchPick repo={name} value={resource.ref} onChange={onBranch} />}
      {!armed && <IconButton icon={Pencil} label={`Edit ${name}`} onClick={onEdit} />}
      <TwoStep
        armed={armed}
        onArm={setArmed}
        question="Remove this repository?"
        act={{ label: "Remove", danger: true, icon: Trash2 }}
        onAct={onRemove}
        rest={<IconButton icon={Trash2} label={`Remove ${name}`} onClick={() => setArmed(true)} />}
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
      <FormRow label={label} {...(key === "url" && error !== null && { error })} field={<Input bare verbatim autoFocus={key === "url"} label={label} value={draft[key]} onChange={(next) => (key === "url" && setError(null), setDraft({ ...draft, [key]: next }))} />} />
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
          {field("ref", "Starting branch", "A branch, tag or commit. Empty for the usual one.")}
          <FormGroup note="One a line. Empty for the whole repository.">
            <FormRow label="Only these folders" long field={<TextArea bare verbatim label="Only these folders" rows={2} value={draft.paths} onChange={(paths) => setDraft({ ...draft, paths })} />} />
          </FormGroup>
        </Stack>
      </Form>
    </Modal>
  );
}
