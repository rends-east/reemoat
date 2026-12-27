import { Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Form, FormGroup, FormRow, Input, List, ListRow, Stack, Text, TextArea } from "@reemoat/ui";
import { Button } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { ConfirmAct } from "../settings/kit";
import { toast } from "../../ui/Toast";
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
    <Stack gap="s">
      {repos.length === 0 ? (
        <Text role="small" tone="muted" as="p">No repositories yet.</Text>
      ) : (
        <List label="Repositories">
          {repos.map((repo, at) => (
            <Row key={repo.url} repo={repo} writes={writes} onEdit={() => setEditing(at)} onRemove={() => remove(at)} />
          ))}
        </List>
      )}
      {writes && (
        <Button size="sm" tone="ghost" onClick={() => setEditing("new")}>
          <Plus size={13} aria-hidden />
          Add repository
        </Button>
      )}
      {editing !== null && <RepoForm workspace={workspace} at={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </Stack>
  );
}

function Row({ repo, writes, onEdit, onRemove }: { repo: Repo; writes: boolean; onEdit: () => void; onRemove: () => Promise<void> }): ReactNode {
  const [asking, setAsking] = useState(false);
  const more = [repo.description ?? "", repo.sparsePaths === undefined ? "" : `only ${repo.sparsePaths.join(", ")}`].filter((one) => one !== "");
  return (
    <>
      <ListRow
        title={<Outside url={repo.url}>{repo.url}</Outside>}
        {...(more.length > 0 && { note: more.join(" · ") })}
        {...(writes && {
          menu: (
            <RowActions
              label={`Actions for ${repo.url}`}
              items={[
                { kind: "act", label: "Edit…", onPick: onEdit },
                { kind: "line" },
                { kind: "act", label: "Remove…", danger: true, onPick: () => setAsking(true) },
              ]}
            />
          ),
        })}
      />
      {asking && <ConfirmAct title="Remove it from the list?" words={repo.url} act="Remove" icon={X} onAct={() => void onRemove()} onClose={() => setAsking(false)} />}
    </>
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
          <Button size="sm" tone="finish" disabled={busy} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <Form onSubmit={() => void save()}>
        <Stack gap="s">
          <FormGroup note="http, https or SSH.">
            <FormRow label="Address" field={<Input bare verbatim label="Address" value={draft.url} onChange={(url) => setDraft({ ...draft, url })} />} />
          </FormGroup>
          <FormGroup>
            <FormRow label="What it is" field={<Input bare label="What it is" maxLength={2000} value={draft.description} onChange={(description) => setDraft({ ...draft, description })} />} />
          </FormGroup>
          <FormGroup note="One a line. Empty for the whole repository.">
            <FormRow label="Only these folders" long field={<TextArea bare verbatim label="Only these folders" rows={2} value={draft.paths} onChange={(paths) => setDraft({ ...draft, paths })} />} />
          </FormGroup>
          {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        </Stack>
      </Form>
    </Modal>
  );
}
