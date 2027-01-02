import { Button, Chevron, Confirm, Empty, FootActs, Form, FormGroup, FormRow, Icon, Inline, Input, List, ListRow, Skeleton, Stack, Text, TextArea } from "@reemoat/ui";
import { ExternalLink, ArrowLeft } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { go, href } from "../route";
import { SubPage } from "../settings/SubPage";
import type { Workspace } from "../types";
import { useGit } from "./hooks";
import { HostMark, Outside } from "./Marks";
import { bareUrl, repoDraft, repoLine, repoName, reposWith, type RepoDraft } from "./model";
import { saveCode } from "./save";
import type { ListedRepo } from "./types";

function useListed(workspace: Workspace): ListedRepo[] | "failed" | null {
  const { store } = useApp();
  const { listed, epoch } = useGit();
  const urls = (workspace.repos ?? []).map((one) => one.url).join("\n");
  useEffect(() => void store.git.loadListed(), [store, epoch, urls]);
  return listed;
}

export function RepoList({ workspace, staff }: { workspace: Workspace; staff: boolean }): ReactNode {
  const { store } = useApp();
  const listed = useListed(workspace);
  const repos = workspace.repos ?? [];
  if (listed === null && repos.length > 0) return <Skeleton rows={Math.min(repos.length, 5)} />;
  if (listed === "failed") return <Empty action={<Button size="sm" kind="secondary" flush="start" onClick={() => void store.git.loadListed()}>Retry</Button>}>The repositories did not load.</Empty>;
  const known = new Map((listed ?? []).map((one) => [one.url, one]));
  return (
    <List label="Repositories">
      {repos.length === 0 && <FormRow label={<Text role="small" tone="muted">No repositories yet</Text>} />}
      {repos.map((repo, at) => {
        const one = known.get(repo.url);
        const name = one?.name ?? repoName(repo.url);
        const line = one === undefined ? null : repoLine(one);
        return (
          <ListRow
            key={repo.url}
            marker={false}
            {...(staff && { href: href.setting("code", `repo-${at}`) })}
            lead={<HostMark provider={one?.provider ?? null} />}
            title={<span className="wrap-anywhere" title={bareUrl(repo.url)}>{staff ? name : <Outside url={bareUrl(repo.url)}>{name}</Outside>}</span>}
            {...(line !== null && { note: <Text role="small" tone={line.danger ? "danger" : "muted"}>{line.words}</Text> })}
          >
            {staff && <Chevron />}
          </ListRow>
        );
      })}
      {staff && <FormRow kind="act" label="Add repositories" onPress={() => go(href.setting("code", "repo"))} />}
    </List>
  );
}

export function RepoPage({ workspace, at }: { workspace: Workspace; at: number }): ReactNode {
  const repo = (workspace.repos ?? [])[at];
  return (
    <SubPage title={repo === undefined ? "Repository" : repoName(repo.url)} back={href.setting("code")} name="Code">
      {repo === undefined ? <Empty page act={{ icon: ArrowLeft, label: "Go to Code", onPress: () => go(href.setting("code")), fill: true }}>That repository is not listed</Empty> : <RepoForm key={at} workspace={workspace} at={at} />}
    </SubPage>
  );
}

function RepoForm({ workspace, at }: { workspace: Workspace; at: number }): ReactNode {
  const { store } = useApp();
  const repos = workspace.repos ?? [];
  const [draft, setDraft] = useState<RepoDraft>(() => repoDraft(repos[at] ?? null));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const save = async (): Promise<void> => {
    if (busy) return;
    const next = reposWith(repos, at, draft);
    if (typeof next === "string") return setError(next);
    setBusy(true);
    setError(null);
    const refused = await saveCode(store, workspace.id, { repos: next });
    if (refused === null) return go(href.setting("code"));
    setBusy(false);
    setError(refused);
  };
  const remove = async (): Promise<void> => {
    const refused = await saveCode(store, workspace.id, { repos: repos.filter((_, index) => index !== at).map((one) => ({ ...one, url: bareUrl(one.url) })) });
    if (refused === null) go(href.setting("code"));
    else toast("error", refused);
  };
  return (
    <Form onSubmit={() => void save()}>
      <Stack gap="s">
        <FormGroup note="http, https or SSH.">
          <FormRow label="Address" {...(error !== null && { error })} field={<Input bare verbatim label="Address" placeholder="https://github.com/owner/repository" value={draft.url} onChange={(url) => (setError(null), setDraft({ ...draft, url }))} />} />
        </FormGroup>
        <AccountOf workspace={workspace} at={at} />
        <FormGroup>
          <FormRow label="What it is" field={<Input bare label="What it is" placeholder="Optional" maxLength={2000} value={draft.description} onChange={(description) => setDraft({ ...draft, description })} />} />
        </FormGroup>
        <FormGroup title="Only these folders" note="One a line. Empty for the whole repository.">
          <FormRow whole label="Only these folders" field={<TextArea bare verbatim label="Only these folders" placeholder="The whole repository" value={draft.paths} onChange={(paths) => setDraft({ ...draft, paths })} />} />
        </FormGroup>
        <Button wide kind="finish" type="submit" busy={busy} disabled={draft.url.trim() === ""}>Save</Button>
        <FootActs danger={{ label: "Remove", onPress: () => setAsking(true) }} />
      </Stack>
      {asking && (
        <Confirm title="Remove it from the list?" confirm="Remove" danger onClose={() => setAsking(false)} onConfirm={() => (setAsking(false), void remove())}>
          <Text as="p" wrap>{bareUrl(repos[at]?.url ?? "")}</Text>
        </Confirm>
      )}
    </Form>
  );
}

function AccountOf({ workspace, at }: { workspace: Workspace; at: number }): ReactNode {
  const { store } = useApp();
  const listed = useListed(workspace);
  const { installations, epoch } = useGit();
  useEffect(() => void store.git.loadInstallations(), [store, epoch]);
  const url = (workspace.repos ?? [])[at]?.url;
  const one = Array.isArray(listed) ? listed.find((entry) => entry.url === url) : undefined;
  if (one === undefined) return listed === null ? <Skeleton rows={1} /> : null;
  const line = repoLine(one);
  const source = one.source;
  const app = source?.kind === "installation" && installations !== null && installations !== "failed" ? installations.installations.find((held) => held.id === source.id) : undefined;
  const label = (
    <Inline gap="xs">
      <HostMark provider={one.provider} />
      <Text tone={line.danger ? "danger" : source === null ? "muted" : "fg"}>{line.words}</Text>
    </Inline>
  );
  const out = one.state === "unseen" ? app?.settingsUrl : undefined;
  const page = href.setting("code", source === null ? "account" : `${source.kind === "installation" ? "a" : "c"}-${source.id}`);
  return (
    <List label="Account">
      {out !== undefined ? (
        <FormRow marker={false} label={label}>
          <Button size="sm" kind="secondary" flush="end" href={out} external>
            <Inline gap="2xs">
              Give it access
              <Icon as={ExternalLink} size={14} />
            </Inline>
          </Button>
        </FormRow>
      ) : (
        <FormRow marker={false} label={label} {...(source === null && { value: <Text weight={600}>Connect</Text> })} onPress={() => go(page)} />
      )}
    </List>
  );
}
