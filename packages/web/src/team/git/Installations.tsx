import { Building2, User, Unplug } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Checkbox, FormGroup, FormRow, List, ListRow, SearchInput, Stack, Text } from "@reemoat/ui";
import { Button, Empty, Icon, Skeleton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { ConfirmAct } from "../settings/kit";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Modal } from "../parts";
import { useGit } from "./hooks";
import { GoOutside, Outside } from "./Marks";
import { addressFor, listedKeys, permissionWords, refusalWords, repoKey, reposAdded } from "./model";
import { saveCode } from "./save";
import type { Installation, InstallationRepo } from "./types";

const PAGES = 20;
const SHOWN = 200;

/** The server's GitHub App, where it has one; nothing otherwise. */
export function Installations(): ReactNode {
  const { store, state } = useApp();
  const { installations: held, epoch } = useGit();
  const [adding, setAdding] = useState<Installation | null>(null);
  const [busy, setBusy] = useState(false);
  /** Good for a quarter of an hour, and gone with the page. */
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => void store.git.loadInstallations(), [store, epoch]);
  if (held === null) return <Skeleton rows={1} />;
  if (held === "failed") return <Empty failed action={<Button size="sm" onClick={() => void store.git.loadInstallations()}>Retry</Button>}>The installations did not load.</Empty>;
  if (!held.configured && held.installations.length === 0) return null;

  const connect = async (mode: "install" | "existing"): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    setBusy(true);
    try {
      const said = await store.client.git.startApp(w, mode);
      setNext(said.url);
      if (!said.configured) toast("error", "This server has no GitHub App.");
      if (said.url === null) await store.git.loadInstallations();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
    setBusy(false);
  };

  return (
    <Stack gap="s">
      {held.installations.length > 0 && (
        <List label="GitHub App installations">
          {held.installations.map((one) => (
            <Row key={one.id} installation={one} manages={held.canManage} browse={held.browse} onAdd={() => setAdding(one)} />
          ))}
          {held.canManage && held.configured && <FormRow kind="act" label="Connect another account" onPress={busy ? undefined : () => void connect("install")} />}
          {held.canManage && held.configured && <FormRow kind="act" label="App already installed" onPress={busy ? undefined : () => void connect("existing")} />}
        </List>
      )}
      {held.canManage && held.configured && held.installations.length === 0 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" tone="primary" disabled={busy} onClick={() => void connect("install")}>Connect with GitHub</Button>
          <Button size="sm" tone="ghost" disabled={busy} onClick={() => void connect("existing")}>App already installed</Button>
        </div>
      )}
      {next !== null && <GoOutside url={next}>Continue to GitHub</GoOutside>}
      {adding !== null && <Picker installation={adding} onClose={() => setAdding(null)} />}
    </Stack>
  );
}

function Row({ installation, manages, browse, onAdd }: { installation: Installation; manages: boolean; browse: boolean; onAdd: () => void }): ReactNode {
  const { store, state } = useApp();
  const [armed, setArmed] = useState(false);
  const by = state.members.find((one) => one.userId === installation.connectedBy)?.name;
  const missing = installation.missingPermissions ?? [];
  const remove = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      await store.client.git.removeInstallation(w, installation.id);
      await store.git.loadInstallations();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
  };
  return (
    <>
      <ListRow
        lead={<Icon as={installation.accountType === "Organization" ? Building2 : User} size={14} />}
        title={installation.account}
        note={
          <>
            GitHub App{by !== undefined && `, connected by ${by}`}
            {missing.length > 0 && (
              <span role="alert" className="block text-danger">
                Missing permissions: {permissionWords(missing)}.{" "}
                {installation.permissionsUrl !== undefined && <Outside url={installation.permissionsUrl}>Approve them on GitHub</Outside>}
              </span>
            )}
          </>
        }
        {...(manages && { menu: <RowActions label={`Actions for ${installation.account}`} items={[{ kind: "act", label: "Remove…", danger: true, onPick: () => setArmed(true) }]} /> })}
      />
      {manages && browse && !armed && <FormRow kind="act" label="Add repositories" onPress={onAdd} />}
      {armed && (
        <ConfirmAct
          title="Remove it from this workspace?"
          words="Its pull requests stay and stop updating. The App stays installed on GitHub."
          act="Remove" icon={Unplug}
          onAct={() => void remove()}
          onClose={() => setArmed(false)}
        />
      )}
    </>
  );
}

/** Every page is read, so that the search covers all the installation sees. */
function Picker({ installation, onClose }: { installation: Installation; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [repos, setRepos] = useState<InstallationRepo[]>([]);
  const [reading, setReading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const w = state.workspace?.id;
  const listed = listedKeys(state.workspace?.repos ?? []);

  useEffect(() => {
    if (w === undefined) return;
    let live = true;
    void (async () => {
      try {
        let page: number | null = 1;
        for (let read = 0; live && page !== null && read < PAGES; read += 1) {
          const said = await store.client.git.installationRepos(w, installation.id, page);
          if (live) setRepos((before) => (page === 1 ? said.repositories : [...before, ...said.repositories]));
          page = said.nextPage;
        }
      } catch (cause) {
        if (!live) return;
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else setError(refusalWords(cause));
      }
      if (live) setReading(false);
    })();
    return () => {
      live = false;
    };
  }, [store, w, installation.id]);

  const wanted = search.trim().toLowerCase();
  const found = repos.filter((one) => wanted === "" || `${one.fullName} ${one.description}`.toLowerCase().includes(wanted));
  const add = async (): Promise<void> => {
    if (w === undefined || busy) return;
    const next = reposAdded(state.workspace?.repos ?? [], repos.filter((one) => picked.has(one.fullName)));
    if (typeof next === "string") return setError(next);
    setBusy(true);
    setError(null);
    const refused = await saveCode(store, w, { repos: next });
    if (refused === null) return onClose();
    setBusy(false);
    setError(refused);
  };
  const toggle = (name: string): void => {
    const next = new Set(picked);
    if (!next.delete(name)) next.add(name);
    setPicked(next);
  };

  return (
    <Modal
      title={`Repositories of ${installation.account}`}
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
        {found.length > 0 && (
          <FormGroup>
            {found.slice(0, SHOWN).map((one) => {
              const key = repoKey(addressFor(one));
              const already = key !== null && listed.has(key);
              const about = [already ? "listed already" : "", one.private ? "private" : "", one.archived ? "archived" : "", one.description].filter((word) => word !== "");
              return (
                <FormRow
                  key={one.fullName}
                  label={
                    <span className="block wrap-anywhere">
                      {one.fullName}
                      {about.length > 0 && <span className="block text-xs text-muted">{about.join(" · ")}</span>}
                    </span>
                  }
                >
                  <Checkbox hideLabel label={one.fullName} disabled={already} checked={already || picked.has(one.fullName)} onChange={() => toggle(one.fullName)} />
                </FormRow>
              );
            })}
          </FormGroup>
        )}
        {found.length > SHOWN && <Text role="small" tone="muted" as="p">{found.length - SHOWN} more. Search to narrow them.</Text>}
        {reading ? (
          <Text role="small" tone="muted" as="p">Reading the list from GitHub…</Text>
        ) : (
          error === null && found.length === 0 && <Text role="small" tone="muted" as="p">{repos.length === 0 ? "The installation sees no repository." : "None match."}</Text>
        )}
      </Stack>
    </Modal>
  );
}
