import { Button, Checkbox, Empty, Foot, FormGroup, FormRow, SearchInput, Skeleton, Stack, Text } from "@reemoat/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { useApp } from "../context";
import { go, href } from "../route";
import { SubPage } from "../settings/SubPage";
import type { Workspace } from "../types";
import { useGit } from "./hooks";
import { accountTitle, addressFor, addressProblem, listedKeys, looksLikeAddress, refusalWords, repoKey, repoName, reposAdded } from "./model";
import { saveCode } from "./save";
import type { InstallationRepo, InstallationRepos } from "./types";

const PAGES = 20;
const SHOWN = 200;

interface Source {
  id: string;
  kind: "installation" | "connection";
  provider: string;
  title: string;
  settingsUrl?: string | undefined;
}

interface Choice {
  url: string;
  description: string;
}

/** A server's own web address may name it by something else at home, so a connection's is taken by its clone address. */
const urlOf = (source: Source, repo: InstallationRepo): string => (source.kind === "connection" ? repo.cloneUrl || addressFor(repo) : addressFor(repo));

/** Every repository the accounts see, one group each, or the one address pasted. */
export function AddRepos({ workspace, account }: { workspace: Workspace; account: string | null }): ReactNode {
  const { store } = useApp();
  const { installations, connections, epoch } = useGit();
  useEffect(() => {
    void store.git.loadInstallations();
    void store.git.loadConnections();
  }, [store, epoch]);
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<ReadonlyMap<string, Choice>>(new Map());
  const [skip, setSkip] = useState(false);
  const [asked, setAsked] = useState(false);
  const [seen, setSeen] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const told = useCallback((id: string, keys: readonly string[]) => setSeen((now) => new Map(now).set(id, keys)), []);

  const known = installations !== null && connections !== null;
  const sources: Source[] = [
    ...(installations !== null && installations !== "failed" && installations.configured && installations.browse ? installations.installations : []).map(
      (one): Source => ({ id: one.id, kind: "installation", provider: "github", title: accountTitle("github", one.account, ""), settingsUrl: one.settingsUrl }),
    ),
    ...(connections !== null && connections !== "failed" ? connections.connections : []).map(
      (one): Source => ({ id: one.id, kind: "connection", provider: one.provider, title: accountTitle(one.provider, one.account, new URL(one.instanceUrl).host) }),
    ),
  ].filter((one) => account === null || one.id === account);

  const listed = listedKeys(workspace.repos ?? []);
  const address = looksLikeAddress(typed) ? typed.trim() : null;
  const bad = address === null ? null : addressProblem(address);
  const pasted = address === null || bad !== null ? null : (repoKey(address) ?? address);
  const found = pasted !== null && [...seen].some(([id, keys]) => sources.some((one) => one.id === id) && keys.includes(pasted));
  const chosen = new Map(picked);
  if (pasted !== null && address !== null && !skip && !listed.has(pasted)) chosen.set(pasted, chosen.get(pasted) ?? { url: address, description: "" });
  const count = [...chosen.keys()].filter((key) => !listed.has(key)).length;

  const tickable = sources.some((one) => seen.get(one.id)?.some((key) => !listed.has(key)) === true);
  const toggle = (key: string, one: Choice): void => {
    setError(null);
    if (key === pasted) return setSkip(!skip);
    const next = new Map(picked);
    if (!next.delete(key)) next.set(key, one);
    setPicked(next);
  };
  const add = async (): Promise<void> => {
    if (busy || count === 0) return;
    const next = reposAdded(workspace.repos ?? [], [...chosen.values()].map((one) => ({ htmlUrl: one.url, cloneUrl: "", sshUrl: "", description: one.description })));
    if (typeof next === "string") return setError(next);
    setBusy(true);
    setError(null);
    const refused = await saveCode(store, workspace.id, { repos: next });
    if (refused === null) return go(href.setting("code"));
    setBusy(false);
    setError(refused);
  };

  return (
    <SubPage title="Add repositories" back={href.setting("code")} name="Code">
      <Stack gap="m">
        <Stack gap="2xs">
          <SearchInput
            label="Search or paste an address"
            placeholder="Search or paste an address"
            value={typed}
            onChange={(next) => (setTyped(next), setSkip(false), setAsked(false), setError(null))}
            onKeyDown={(event) => event.key === "Enter" && setAsked(true)}
          />
          {asked && bad !== null && <Text role="small" tone="danger" as="p">{bad}</Text>}
        </Stack>
        {pasted !== null && !found && (
          <FormGroup>
            <RepoRow name={address ?? ""} about={listed.has(pasted) ? ["added"] : []} already={listed.has(pasted)} checked={chosen.has(pasted)} onToggle={() => setSkip(!skip)} />
          </FormGroup>
        )}
        {!known ? (
          <Skeleton rows={4} />
        ) : (
          <>
            {(installations === "failed" || connections === "failed") && (
              <Empty action={<Button size="sm" kind="secondary" flush="start" onClick={() => void (installations === "failed" ? store.git.loadInstallations() : store.git.loadConnections())}>Retry</Button>}>The accounts did not load.</Empty>
            )}
            {account !== null && sources.length === 0 && <Empty>There is no such account.</Empty>}
            {sources.map((source, at) => (
              <Group
                key={source.id}
                source={source}
                wanted={address === null ? typed.trim().toLowerCase() : ""}
                only={address === null ? null : (pasted ?? "")}
                listed={listed}
                chosen={chosen}
                onToggle={toggle}
                onRead={told}
                // A later group waits for the earlier ones, so that no row leaves it after it is drawn.
                earlier={sources.slice(0, at).every((one) => seen.has(one.id)) ? new Set(sources.slice(0, at).flatMap((one) => seen.get(one.id) ?? [])) : null}
              />
            ))}
          </>
        )}
        {account === null && known && (
          <FormGroup>
            <FormRow kind="act" label="Connect an account" onPress={() => go(href.setting("code", "account"))} />
          </FormGroup>
        )}
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        {(address !== null || tickable) && (
          <Foot>
            <Button wide kind="finish" busy={busy} disabled={count === 0} onClick={() => void add()}>{count > 1 ? `Add ${count}` : "Add"}</Button>
          </Foot>
        )}
      </Stack>
    </SubPage>
  );
}

function RepoRow({ name, about, already, checked, onToggle }: { name: string; about: readonly string[]; already: boolean; checked: boolean; onToggle: () => void }): ReactNode {
  return (
    <FormRow
      marker={false}
      label={
        <span className="block wrap-anywhere">
          {name}
          {about.length > 0 && <span className="block"><Text role="small" tone="muted">{about.join(" · ")}</Text></span>}
        </span>
      }
    >
      <Checkbox hideLabel label={name} disabled={already} checked={already || checked} onChange={onToggle} />
    </FormRow>
  );
}

/** One account's repositories, read by itself: its own wait and its own failure. `only` leaves the one of a pasted address. */
function Group({
  source,
  wanted,
  only,
  listed,
  chosen,
  onToggle,
  onRead,
  earlier,
}: {
  source: Source;
  wanted: string;
  only: string | null;
  listed: ReadonlySet<string>;
  chosen: ReadonlyMap<string, Choice>;
  onToggle: (key: string, one: Choice) => void;
  onRead: (id: string, keys: readonly string[]) => void;
  /** What the groups above show; null while one of them is still reading. */
  earlier: ReadonlySet<string> | null;
}): ReactNode {
  const { store, state } = useApp();
  const [repos, setRepos] = useState<InstallationRepo[]>([]);
  const [reading, setReading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const w = state.workspace?.id;

  useEffect(() => {
    if (w === undefined) return;
    let live = true;
    setReading(true);
    setFailed(null);
    void (async () => {
      try {
        const all: InstallationRepo[] = [];
        let page: number | null = 1;
        for (let read = 0; live && page !== null && read < PAGES; read += 1) {
          const said: InstallationRepos = await (source.kind === "installation" ? store.client.git.installationRepos(w, source.id, page) : store.client.git.connectionRepos(w, source.id, page));
          all.push(...said.repositories);
          if (live) setRepos([...all]);
          page = said.nextPage;
        }
        if (live) onRead(source.id, all.flatMap((one) => repoKey(urlOf(source, one)) ?? []));
      } catch (cause) {
        if (!live) return;
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else setFailed(refusalWords(cause, source.provider));
        onRead(source.id, []);
      }
      if (live) setReading(false);
    })();
    return () => {
      live = false;
    };
  }, [store, w, source.id, turn]);

  const own = repos.map((repo) => ({ repo, url: urlOf(source, repo), key: repoKey(urlOf(source, repo)) })).filter((one) => one.key === null || earlier?.has(one.key) !== true);
  const rows = own
    .filter((one) => (only !== null ? one.key === only : wanted === "" || `${one.repo.fullName} ${one.repo.description}`.toLowerCase().includes(wanted)));
  // A pasted address is shown where it is listed, and nowhere else.
  if (only !== null && rows.length === 0) return null;
  const empty = !reading && failed === null && rows.length === 0;
  return (
    <Stack gap="xs" align="stretch">
      {earlier === null || (reading && repos.length === 0) ? (
        <FormGroup title={source.title}>
          <Skeleton rows={3} />
        </FormGroup>
      ) : (
        <FormGroup title={source.title}>
          {rows.slice(0, SHOWN).map(({ repo, url, key }) => {
            const already = key !== null && listed.has(key);
            const about = [already ? "added" : "", repo.private ? "private" : "", repo.archived ? "archived" : "", repo.description].filter((word) => word !== "");
            return <RepoRow key={repo.fullName} name={repoName(url)} about={about} already={already} checked={key !== null && chosen.has(key)} onToggle={() => key !== null && onToggle(key, { url, description: repo.description })} />;
          })}
          {empty && <FormRow label={<Text tone="muted">{repos.length === 0 ? "It sees no repository." : own.length === 0 ? "Nothing else here." : "None match."}</Text>} />}
          {failed !== null && <FormRow label={<Text tone="danger" wrap>{failed}</Text>} />}
          {failed !== null && <FormRow kind="act" label="Retry" onPress={() => setTurn(turn + 1)} />}
        </FormGroup>
      )}
      {rows.length > SHOWN && <Text role="small" tone="muted" as="p">{rows.length - SHOWN} more. Search to narrow them.</Text>}
      {source.settingsUrl !== undefined && only === null && (
        <Stack align="start">
          <Button size="sm" kind="quiet" href={source.settingsUrl} external>Choose what it sees on GitHub</Button>
        </Stack>
      )}
    </Stack>
  );
}
