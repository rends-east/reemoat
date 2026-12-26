import { Check, LogOut, Trash2 } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { ageText, deleteAccountError, orderKeys, passwordProblem, passwordProblemText, PASSWORD_MIN, thisBrowsersKey } from "../../account.js";
import { clearSession, currentCredential } from "../../cp.js";
import type { ApiKeyRecord } from "../../cp.js";
import { mailUsable, type InstanceConfig } from "../../instance.js";
import type { Security } from "../../cp.js";
import { shortDuration, Badge, Button, DangerButton, Icon } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { subscribeTheme } from "../../theme.js";
import { ownedOf, SoleOwner, type Owned } from "./SoleOwner";
import type { Me, SessionRecord } from "../../wire.js";
import { useApp } from "../context.js";
import { day, PageBody } from "../parts.js";
import { Section } from "../people/TeamPage.js";
import { go } from "../route.js";
import { PageHeader } from "../shell/PageHeader.js";
import { ConnectionsSection } from "../connections/ConnectionsSection.js";
import { appearance, APPEARANCES, chooseAppearance } from "./appearance.js";
import { Ask, Pending, ROW, Secret, TextField, useAccountApi, useLoad, useRefusal, type Loaded } from "./bits.js";
import { Profile } from "./Profile.js";
import { KEY_ENDS, KEY_OPENS, keyOpens, keyScopes } from "./words.js";
import { Pick } from "../automation/Fields.js";
import { PasswordByLetter, SecuritySections } from "./Security.js";
import { sessionName, sessionPlace } from "./words.js";

export function AccountPage(): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me());
  const config = useLoad(() => api.config());
  const security = useLoad(() => api.security());
  return (
    <>
      <PageHeader title="Your account" />
      <PageBody>
        {me.data === null ? <Pending of={me} /> : <Body me={me.data} config={config.data} security={security} reload={me.reload} />}
      </PageBody>
    </>
  );
}

function Body({ me, config, security, reload }: { me: Me; config: InstanceConfig | null; security: Loaded<Security>; reload: () => void }): ReactNode {
  const held = security.data;
  return (
    <>
      <Profile me={me} picture={held?.picture ?? null} reload={security.reload} renamed={reload} />
      <Email me={me} config={config} reload={reload} />
      {held !== null && !held.hasPassword && held.google.linked !== null ? <PasswordByLetter me={me} config={config} /> : <Password me={me} reload={reload} />}
      {held === null ? <Pending of={security} /> : <SecuritySections security={held} me={me} reload={security.reload} />}
      <Look />
      <Sessions me={me} />
      <Keys me={me} />
      <ConnectionsSection />
      <Delete me={me} />
    </>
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
    <Section title="Email">
      <div className={ROW}>
        <span className="min-w-0 flex-1 truncate text-sm">{held ?? "No address"}</span>
        {unconfirmed && <Badge tone="strong">unconfirmed</Badge>}
        {mail && unconfirmed && <Button size="sm" onClick={() => open(held)}>Send the link again</Button>}
        {mail && <Button size="sm" onClick={() => open("")}>{held === null ? "Add address" : "Change"}</Button>}
      </div>
      <p className="mt-1 text-xs text-muted">
        {!mail ? "This server cannot send mail." : unconfirmed ? "Open the link we sent to confirm it." : held === null ? "Needed to reset your own password." : "Where a password reset goes."}
      </p>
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
    </Section>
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
    <Section title="Password">
      <div className={ROW}>
        <span className="min-w-0 flex-1 text-sm">{value}</span>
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
      </div>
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
    </Section>
  );
}

function Look(): ReactNode {
  const chosen = useSyncExternalStore(subscribeTheme, appearance);
  return (
    <Section title="Appearance">
      <div role="radiogroup" aria-label="Appearance" className="flex flex-wrap gap-2">
        {APPEARANCES.map((one) => (
          <button
            key={one.value}
            type="button"
            role="radio"
            aria-checked={chosen === one.value}
            onClick={() => chooseAppearance(one.value)}
            className={`tap press inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-sm ${chosen === one.value ? "border-brand font-medium" : "border-edge-strong text-muted hover:text-fg"}`}
          >
            {chosen === one.value && <Icon as={Check} size={13} />}
            {one.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Kept in this browser.</p>
    </Section>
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
    <Section title="Sessions">
      {rows.data === null ? (
        <Pending of={rows} />
      ) : rows.data.length === 0 ? (
        <p className="text-sm text-muted">Signed in with an API key: there is nothing to end.</p>
      ) : (
        <ul>
          {rows.data.map((row) => (
            <SessionRow key={row.id} row={row} onEnd={() => setEnding(row.id)} />
          ))}
        </ul>
      )}
      {others > 0 && (
        <div className="mt-2 flex justify-end">
          <Button size="sm" onClick={() => setEnding("others")}>Sign out all others</Button>
        </div>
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
    </Section>
  );
}

function SessionRow({ row, onEnd }: { row: SessionRecord; onEnd: () => void }): ReactNode {
  const place = sessionPlace(row);
  return (
    <li className={ROW}>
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
      {!row.current && <Button size="sm" onClick={onEnd}>Sign out</Button>}
    </li>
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
    <Section title="API keys">
      {keys.data === null ? (
        <Pending of={keys} />
      ) : keys.data.length === 0 ? (
        <p className="text-sm text-muted">No keys yet.</p>
      ) : (
        <ul>
          {keys.data.map((key) => (
            <li key={key.id} className={ROW}>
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
              {key.revokedAt === null ? <Button size="sm" onClick={() => revoke(key)}>Revoke</Button> : <Badge>revoked</Badge>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-muted">{live >= MAX_KEYS ? `${MAX_KEYS} of ${MAX_KEYS}; revoke one first.` : "A key opens your account: give it no more than it needs."}</p>
        <Button size="sm" disabled={keys.data === null || live >= MAX_KEYS} onClick={open}>New key</Button>
      </div>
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
      {minted !== null && <Secret title="Your new API key" value={minted} note="Shown once. cpctl reads it from REEMOAT_CP_KEY." onClose={() => setMinted(null)} />}
    </Section>
  );
}

function Delete({ me }: { me: Me }): ReactNode {
  const api = useAccountApi();
  const { store } = useApp();
  const [asking, setAsking] = useState(false);
  const [owned, setOwned] = useState<Owned[]>([]);
  return (
    <Section title="Delete account">
      <p className="mb-2 text-sm text-muted">Your sign-ins and API keys go, and your machines leave this server. This cannot be undone.</p>
      <DangerButton icon={Trash2} onClick={() => setAsking(true)}>Delete account</DangerButton>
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
    </Section>
  );
}
