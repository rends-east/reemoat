import { LogOut, Trash2, KeyRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ageText, deleteAccountError, orderKeys, passwordProblem, passwordProblemText, PASSWORD_MIN, thisBrowsersKey } from "../../account.js";
import { clearSession, currentCredential } from "../../cp.js";
import type { ApiKeyRecord } from "../../cp.js";
import { mailUsable, type InstanceConfig } from "../../instance.js";
import { shortDuration, Badge, Button, DangerButton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { toast } from "../../ui/Toast";
import { ownedOf, SoleOwner, type Owned } from "./SoleOwner";
import type { Me, SessionRecord } from "../../wire.js";
import { useApp } from "../context.js";
import { day } from "../parts.js";
import { go, href } from "../route.js";
import { ConnectionsSection } from "../connections/ConnectionsSection.js";
import { Calls } from "../connections/Lists.js";
import { WorkspaceConnections } from "../connections/WorkspaceConnections.js";
import { rightsOf } from "../roles.js";
import { ConfirmAct, Panel, SaveMark, Segments, SettingRow, SettingsBody, SettingsCard, SettingsGroup, useAutosave } from "../settings/kit.js";
import { AboutYou } from "./AboutYou.js";
import { Ask, Pending, Secret, TextField, useAccountApi, useLoad, useRefusal } from "./bits.js";
import { Profile } from "./Profile.js";
import { KEY_ENDS, KEY_OPENS, keyOpens, keyScopes } from "./words.js";
import { Pick } from "../automation/Fields.js";
import { GoogleRow, PasswordByLetter, SecuritySections, useGoogleReturn } from "./Security.js";
import { sessionName, sessionPlace } from "./words.js";

export function ProfilePage(): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me());
  if (me.data === null) {
    return (
      <SettingsBody title="Profile">
        <Pending of={me} />
      </SettingsBody>
    );
  }
  return <ProfileBody me={me.data} reload={me.reload} />;
}

function ProfileBody({ me, reload }: { me: Me; reload: () => void }): ReactNode {
  const api = useAccountApi();
  const { store } = useApp();
  const refusal = useRefusal();
  const config = useLoad(() => api.config());
  const security = useLoad(() => api.security());
  // On leaving the field only: the server takes three names a day.
  const name = useAutosave(me.name, async (typed) => {
    const next = typed.trim();
    if (next === "") return "A name cannot be empty.";
    if (next === me.name) return null;
    try {
      await api.rename(next);
    } catch (cause) {
      return refusal(cause);
    }
    store.renamed(next);
    reload();
    return null;
  }, undefined, null);
  useGoogleReturn();
  const held = security.data;
  return (
    <SettingsBody title="Profile" actions={<SaveMark state={name.state} retry={name.retry} />}>
      <Profile me={me} picture={held?.picture ?? null} name={name} reload={security.reload} email={<Email me={me} config={config.data} reload={reload} />} />
      <AboutYou />
      <SettingsGroup title="Sign-in">
        <SettingsCard>
          {held !== null && !held.hasPassword && held.google.linked !== null ? <PasswordByLetter me={me} config={config.data} /> : <Password me={me} reload={reload} />}
          {held !== null && <GoogleRow security={held} me={me} reload={security.reload} />}
        </SettingsCard>
      </SettingsGroup>
      {held === null ? <Pending of={security} /> : <SecuritySections security={held} me={me} reload={security.reload} />}
      <Sessions me={me} />
      <Delete me={me} />
    </SettingsBody>
  );
}

type AccessTab = "programs" | "log" | "keys";

export function AccessPage({ tab }: { tab: string | null }): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me());
  const { state } = useApp();
  const workspace = state.workspace;
  const rights = rightsOf(workspace?.role);
  const [whose, setWhose] = useState<"mine" | "workspace">("mine");
  // A guest has nothing here but the keys.
  const guest = workspace?.role === "guest";
  const shown: AccessTab = guest || tab === "keys" ? "keys" : tab === "log" ? "log" : "programs";
  return (
    <SettingsBody title="Developer access" note="How programs outside this page act as you.">
      {!guest && (
        <div className="mb-6">
          <Segments<AccessTab>
            label="Developer access"
            items={[{ value: "programs", label: "Connected programs" }, { value: "log", label: "Log" }, { value: "keys", label: "API keys" }]}
            value={shown}
            onChange={(next) => go(href.setting("access", next === "programs" ? undefined : next))}
          />
        </div>
      )}
      {shown === "programs" && (
        <>
          <ConnectionsSection />
          {rights.settings && (
            <WorkspaceConnections w={workspace!.id} />
          )}
        </>
      )}
      {shown === "log" && (
        <>
          {rights.settings && (
            <div className="mb-3">
              <Segments label="Whose calls" items={[{ value: "mine", label: "Mine" }, { value: "workspace", label: "Workspace" }]} value={whose} onChange={setWhose} />
            </div>
          )}
          <Panel>
            <Calls key={whose} w={whose === "workspace" && rights.settings ? workspace!.id : null} />
          </Panel>
        </>
      )}
      {shown === "keys" && (me.data === null ? <Pending of={me} /> : <Keys me={me.data} />)}
    </SettingsBody>
  );
}

function Email({ me, config, reload }: { me: Me; config: InstanceConfig | null; reload: () => void }): ReactNode {
  const api = useAccountApi();
  const [asking, setAsking] = useState(false);
  const [address, setAddress] = useState("");
  const held = typeof me.email === "string" && me.email !== "" ? me.email : null;
  const unconfirmed = held !== null && me.emailVerified !== true;
  const mail = mailUsable(config);
  const open = (start: string): void => {
    setAddress(start);
    setAsking(true);
  };
  return (
    <>
      <SettingRow
        label="Email"
        stacked
        note={!mail ? "This server cannot send mail." : unconfirmed ? "Open the link we sent to confirm it." : held === null ? "Needed to reset your own password." : "Where a password reset goes."}
      >
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="min-w-0 truncate text-sm text-muted">{held ?? "No address"}</span>
          {unconfirmed && <Badge tone="strong">unconfirmed</Badge>}
          {mail && unconfirmed && <Button size="sm" onClick={() => open(held)}>Send the link again</Button>}
          {mail && <Button size="sm" onClick={() => open("")}>{held === null ? "Add address" : "Change"}</Button>}
        </div>
      </SettingRow>
      {asking && (
        <Ask
          title={held === null ? "Add an address" : "Email address"}
          label="Send a link"
          me={me}
          ready={address.trim() !== ""}
          onClose={() => setAsking(false)}
          run={async (current) => {
            await api.setEmail(address.trim(), current);
            toast("ok", "Check that address for a link.");
            setAsking(false);
            reload();
          }}
        >
          <TextField label="Address" type="email" autoComplete="email" value={address} onChange={setAddress} autoFocus />
        </Ask>
      )}
    </>
  );
}

function Password({ me, reload }: { me: Me; reload: () => void }): ReactNode {
  const api = useAccountApi();
  const [asking, setAsking] = useState(false);
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const first = me.hasPassword === false;
  const problem = next !== "" || again !== "" ? passwordProblem("", next, again) : null;
  const value = first ? "Not set" : typeof me.passwordChangedAt === "number" ? `Changed ${ageText(Date.now() - me.passwordChangedAt)} ago` : "Set";
  return (
    <>
      <SettingRow label="Password" note={value}>
        <Button
          size="sm"
          onClick={() => {
            setNext("");
            setAgain("");
            setAsking(true);
          }}
        >
          {first ? "Set password" : "Change password"}
        </Button>
      </SettingRow>
      {asking && (
        <Ask
          title={first ? "Set a password" : "Change password"}
          label={first ? "Set password" : "Change password"}
          me={me}
          ready={next !== "" && again !== "" && problem === null}
          onClose={() => setAsking(false)}
          run={async (current) => {
            await api.changePassword(current, next);
            toast("ok", "Password changed.");
            setAsking(false);
            reload();
          }}
        >
          <TextField label="New password" type="password" autoComplete="new-password" value={next} onChange={setNext} hint={problem === null ? `At least ${PASSWORD_MIN} characters.` : passwordProblemText(problem)} autoFocus />
          <TextField label="New password again" type="password" autoComplete="new-password" value={again} onChange={setAgain} />
          {!first && <p className="text-xs text-muted">Changing it signs out other devices.</p>}
        </Ask>
      )}
    </>
  );
}

function Sessions({ me }: { me: Me }): ReactNode {
  const api = useAccountApi();
  const rows = useLoad(() => api.sessions());
  /** A session's id, or "others". */
  const [ending, setEnding] = useState<string | null>(null);
  const others = rows.data?.filter((one) => !one.current).length ?? 0;
  const one = rows.data?.find((row) => row.id === ending);
  return (
    <SettingsGroup title="Sessions" action={others > 0 && <Button size="sm" onClick={() => setEnding("others")}>Sign out all others</Button>}>
      {rows.data === null ? (
        <Pending of={rows} />
      ) : (
        <SettingsCard>
          {rows.data.length === 0 && <p className="px-4 py-3 text-sm text-muted">Signed in with an API key: there is nothing to end.</p>}
          {rows.data.map((row) => (
            <SessionRow key={row.id} row={row} onEnd={() => setEnding(row.id)} />
          ))}
        </SettingsCard>
      )}
      {ending !== null && (
        <Ask
          title={one === undefined ? "Sign out all others?" : `Sign out ${sessionName(one)}?`}
          label="Sign out"
          danger={LogOut}
          me={me}
          onClose={() => setEnding(null)}
          run={async (current) => {
            if (ending === "others") {
              const count = await api.revokeOtherSessions(current);
              toast("ok", count === 1 ? "1 other sign-in ended." : `${count} other sign-ins ended.`);
            } else {
              await api.revokeSession(ending, current);
              toast("ok", "Signed out.");
            }
            setEnding(null);
            rows.reload();
          }}
        >
          <p className="text-sm text-muted">It has to sign in again with the password.</p>
        </Ask>
      )}
    </SettingsGroup>
  );
}

function SessionRow({ row, onEnd }: { row: SessionRecord; onEnd: () => void }): ReactNode {
  const place = sessionPlace(row);
  return (
    <div className="group/row relative flex min-h-14 items-center gap-3 px-4 py-2.5 pr-12 hover:bg-raised/60 focus-within:bg-raised/60">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <span className="min-w-0 truncate font-medium" title={row.userAgent ?? undefined}>{sessionName(row)}</span>
          {row.current && <Badge tone="strong">this device</Badge>}
        </span>
        <span className="block truncate text-2xs text-faint">
          {place !== null && <span className="font-mono">{place} · </span>}
          {row.current ? "in use" : `last used ${shortDuration(Math.max(0, Date.now() - row.lastSeenAt))} ago`}
        </span>
      </span>
      {!row.current && <RowActions label={`Actions for ${sessionName(row)}`} items={[{ kind: "act", label: "Sign out…", danger: true, onPick: onEnd }]} />}
    </div>
  );
}

const choices = (names: Record<string, string>): { value: string; label: string }[] => Object.entries(names).map(([value, label]) => ({ value, label }));

/** Mirrors the control plane's `MAX_KEYS_PER_USER`. */
const MAX_KEYS = 10;

function Keys({ me }: { me: Me }): ReactNode {
  const api = useAccountApi();
  const { store } = useApp();
  const refusal = useRefusal();
  const keys = useLoad(async () => orderKeys(await api.keys()));
  const { state } = useApp();
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState("");
  const [ends, setEnds] = useState<keyof typeof KEY_ENDS>("90");
  const [opens, setOpens] = useState<keyof typeof KEY_OPENS>("full");
  const [workspace, setWorkspace] = useState("");
  const workspaces: Record<string, string> = { "": "All", ...Object.fromEntries(state.workspaces.map((one) => [one.id, one.name])) };
  const open = (): void => {
    setName("");
    setEnds("90");
    setOpens("full");
    setWorkspace("");
    setAsking(true);
  };
  const [minted, setMinted] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiKeyRecord | null>(null);
  const live = keys.data?.filter((key) => key.revokedAt === null && !key.expired).length ?? 0;
  const mine = (key: ApiKeyRecord): boolean => thisBrowsersKey(currentCredential(), key.prefix);
  const revoke = (key: ApiKeyRecord): void => {
    const own = mine(key);
    void api.revokeKey(key.id).then(
      () => {
        // The credential goes before any re-read, or the dead key is refused into an error.
        if (!own) return keys.reload();
        clearSession();
        store.signedOut();
      },
      (cause: unknown) => {
        const words = refusal(cause);
        if (words !== null) toast("error", words);
      },
    );
  };
  return (
    <SettingsGroup
      title="API keys"
      note="A key opens your account: treat it like a password, and give it no more than it needs."
      action={<Button size="sm" disabled={keys.data === null || live >= MAX_KEYS} onClick={open}>New key</Button>}
    >
      {keys.data === null ? (
        <Pending of={keys} />
      ) : (
        <SettingsCard>
          {keys.data.length === 0 && <p className="px-4 py-3 text-sm text-muted">No keys yet.</p>}
          {keys.data.map((key) => (
            <div key={key.id} className="group/row relative flex min-h-14 items-center gap-3 px-4 py-2.5 pr-12 hover:bg-raised/60 focus-within:bg-raised/60">
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm ${key.revokedAt === null ? "" : "text-faint line-through"}`}>{key.name}</span>
                <span className="block text-2xs text-faint">
                  {keyOpens(key.scopes)} · {key.workspaceId === null ? "all workspaces" : (workspaces[key.workspaceId] ?? "another workspace")}
                  {key.expiresAt === null ? " · no end" : !key.expired && ` · ends ${day(key.expiresAt)}`}
                </span>
                <span className="block text-2xs text-faint">
                  <span className="font-mono">rk_{key.prefix}…</span> · made {day(key.createdAt)}
                  {typeof key.lastUsedAt === "number" && ` · last used ${day(key.lastUsedAt)}`}
                  {mine(key) && " · this browser"}
                </span>
              </span>
              {key.expired && <span className="text-xs font-medium text-danger">Ended</span>}
              {key.revokedAt === null ? <RowActions label={`Actions for ${key.name}`} items={[{ kind: "act", label: "Revoke…", danger: true, onPick: () => setRevoking(key) }]} /> : <Badge>revoked</Badge>}
            </div>
          ))}
        </SettingsCard>
      )}
      {live >= MAX_KEYS && <p className="mt-2 text-xs text-muted">{`${MAX_KEYS} of ${MAX_KEYS}; revoke one first.`}</p>}
      {asking && (
        <Ask
          title="New API key"
          label="Create key"
          me={me}
          ready={name.trim() !== ""}
          onClose={() => setAsking(false)}
          run={async (current) => {
            const wanted = { name: name.trim(), days: Number(ends), scopes: keyScopes(opens), workspaceId: workspace === "" ? null : workspace };
            setMinted((await api.mintKey(current, wanted)).apiKey);
            setAsking(false);
            keys.reload();
          }}
        >
          <TextField label="Name" value={name} onChange={(next) => setName(next.slice(0, 64))} autoFocus />
          <Pick label="Ends after" items={choices(KEY_ENDS)} value={ends} onChange={(next) => setEnds(next as keyof typeof KEY_ENDS)} />
          <Pick label="What it opens" items={choices(KEY_OPENS)} value={opens} onChange={(next) => setOpens(next as keyof typeof KEY_OPENS)} />
          <Pick label="Workspace" items={choices(workspaces)} value={workspace} onChange={setWorkspace} />
        </Ask>
      )}
      {revoking !== null && (
        <ConfirmAct title={`Revoke ${revoking.name}?`} words={mine(revoking) ? "It opens this browser, so you are signed out." : "A program using it stops working."} act="Revoke" icon={KeyRound} onAct={() => revoke(revoking)} onClose={() => setRevoking(null)} />
      )}
      {minted !== null && <Secret title="Your new API key" value={minted} note="Shown once. cpctl reads it from REEMOAT_CP_KEY." onClose={() => setMinted(null)} />}
    </SettingsGroup>
  );
}

function Delete({ me }: { me: Me }): ReactNode {
  const api = useAccountApi();
  const { store } = useApp();
  const [asking, setAsking] = useState(false);
  const [owned, setOwned] = useState<Owned[]>([]);
  return (
    <SettingsGroup title="Danger zone">
      <SettingsCard>
        <SettingRow label="Delete account" note="Your sign-ins and API keys go, and your machines leave this server. This cannot be undone.">
          <DangerButton size="sm" icon={Trash2} onClick={() => setAsking(true)}>Delete account</DangerButton>
        </SettingRow>
      </SettingsCard>
      {asking && (
        <Ask
          title={`Delete ${me.name}?`}
          label="Delete account"
          danger={Trash2}
          me={me}
          words={deleteAccountError}
          onClose={() => setAsking(false)}
          run={async (current) => {
            setOwned([]);
            await api.deleteAccount(current).catch((cause: unknown) => {
              setOwned(ownedOf(cause) ?? []);
              throw cause;
            });
            // The next account to sign in here would be sent to a workspace it may not have.
            go("#/");
            await store.signOut();
          }}
        >
          <p className="text-sm">
            This deletes the account {me.name}, its sign-ins and API keys, and takes its machines off this server. You can no longer open any of its workspaces.
            Conversations and files stay on those machines. It cannot be undone.
          </p>
          <SoleOwner workspaces={owned} onClose={() => setAsking(false)} />
        </Ask>
      )}
    </SettingsGroup>
  );
}
