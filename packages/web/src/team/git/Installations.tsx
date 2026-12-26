import { Building2, Plus, User, Unplug } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Empty, FIELD, Icon, Skeleton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { ConfirmAct } from "../settings/kit";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { Labelled } from "../automation/Fields";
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
    <div className="mb-3">
      {held.installations.length > 0 && (
        <ul aria-label="GitHub App installations" className="mb-2 divide-y divide-edge rounded-lg border border-edge bg-surface">
          {held.installations.map((one) => (
            <Row key={one.id} installation={one} manages={held.canManage} browse={held.browse} onAdd={() => setAdding(one)} />
          ))}
        </ul>
      )}
      {held.canManage && held.configured && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" tone={held.installations.length === 0 ? "primary" : "ghost"} disabled={busy} onClick={() => void connect("install")}>
            {held.installations.length === 0 ? "Connect with GitHub" : "Connect another account"}
          </Button>
          <Button size="sm" tone="ghost" disabled={busy} onClick={() => void connect("existing")}>App already installed</Button>
          {next !== null && <GoOutside url={next}>Continue to GitHub</GoOutside>}
        </div>
      )}
      {adding !== null && <Picker installation={adding} onClose={() => setAdding(null)} />}
    </div>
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
    <li className="group/row relative flex flex-wrap items-center gap-2 px-3 py-2 pr-12 hover:bg-raised/60 focus-within:bg-raised/60">
      <span className="flex text-muted">
        <Icon as={installation.accountType === "Organization" ? Building2 : User} size={14} />
      </span>
      <div className="min-w-48 flex-1">
        <p className="text-sm font-medium wrap-anywhere">{installation.account}</p>
        <p className="text-xs text-muted">GitHub App{by !== undefined && `, connected by ${by}`}</p>
        {missing.length > 0 && (
          <p role="alert" className="text-xs text-danger">
            Missing permissions: {permissionWords(missing)}.{" "}
            {installation.permissionsUrl !== undefined && <Outside url={installation.permissionsUrl}>Approve them on GitHub</Outside>}
          </p>
        )}
      </div>
      {manages && browse && !armed && (
        <Button size="sm" tone="ghost" onClick={onAdd}>
          <Plus size={13} aria-hidden />
          Add repositories
        </Button>
      )}
      {manages && (
        <RowActions label={`Actions for ${installation.account}`} items={[{ kind: "act", label: "Remove…", danger: true, onPick: () => setArmed(true) }]} />
      )}
      {armed && (
        <ConfirmAct
          title="Remove it from this workspace?"
          words="Its pull requests stay and stop updating. The App stays installed on GitHub."
          act="Remove" icon={Unplug}
          onAct={() => void remove()}
          onClose={() => setArmed(false)}
        />
      )}
    </li>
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
          <Button size="sm" tone="primary" disabled={busy || picked.size === 0} onClick={() => void add()}>{picked.size === 0 ? "Add" : `Add ${picked.size}`}</Button>
        </>
      }
    >
      <Labelled label="Search">
        {(id) => <input {...VERBATIM_FIELD} autoFocus id={id} type="search" value={search} onChange={(event) => setSearch(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
      </Labelled>
      {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
      <ul className="mt-2 flex flex-col">
        {found.slice(0, SHOWN).map((one) => {
          const key = repoKey(addressFor(one));
          const already = key !== null && listed.has(key);
          const about = [already ? "listed already" : "", one.private ? "private" : "", one.archived ? "archived" : "", one.description].filter((word) => word !== "");
          return (
            <li key={one.fullName}>
              <label className="flex min-h-9 items-start gap-2 py-1 text-sm">
                <input type="checkbox" className={CHECKBOX} disabled={already} checked={already || picked.has(one.fullName)} onChange={() => toggle(one.fullName)} />
                <span className="min-w-0 flex-1 wrap-anywhere">
                  {one.fullName}
                  {about.length > 0 && <span className="block text-xs text-muted">{about.join(" · ")}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {found.length > SHOWN && <p className="mt-1 text-xs text-muted">{found.length - SHOWN} more. Search to narrow them.</p>}
      {reading ? (
        <p role="status" className="mt-2 text-xs text-muted">Reading the list from GitHub…</p>
      ) : (
        error === null && found.length === 0 && <p className="mt-2 text-sm text-muted">{repos.length === 0 ? "The installation sees no repository." : "None match."}</p>
      )}
    </Modal>
  );
}
