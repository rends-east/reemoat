import { LogOut, Trash2, KeyRound } from "lucide-react";
import { Button as KitButton, Dialog, DialogBody, DialogFoot, DialogHead, Form, FormGroup, FormRow, Inline, ListRow, QuietPick, Stack, Text } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ageText, changePasswordError, deleteAccountError, orderKeys, passwordProblem, passwordProblemText, PASSWORD_MIN, thisBrowsersKey } from "../../account.js";
import { clearSession, currentCredential } from "../../cp.js";
import type { ApiKeyRecord, Proof, Security } from "../../cp.js";
import { mailUsable, type InstanceConfig } from "../../instance.js";
import { shortDuration, Badge, Button, DangerButton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { toast } from "../../ui/Toast";
import { ownedOf, SoleOwner, type Owned } from "./SoleOwner";
import type { Me, SessionRecord } from "../../wire.js";
import { useApp } from "../context.js";
import { day } from "../parts.js";
import { SubPage } from "../settings/SubPage.js";
import { go, href } from "../route.js";
import { ConnectionsSection, Copied } from "../connections/ConnectionsSection.js";
import { keyUse } from "../connections/model.js";
import { Calls } from "../connections/Lists.js";
import { WorkspaceConnections } from "../connections/WorkspaceConnections.js";
import { rightsOf } from "../roles.js";
import { ConfirmAct, SaveMark, Segments, SettingRow, SettingsBody, SettingsCard, SettingsGroup, type SaveState } from "../settings/kit.js";
import { AboutYou } from "./AboutYou.js";
import { Pending, TextField, TextRow, useAccountApi, useLoad, useRefusal, type Loaded } from "./bits.js";
import { proofMode, Prove, useProof } from "./Prove.js";
import { Profile, type NameField } from "./Profile.js";
import { Commits } from "./Commits.js";
import { KEY_ENDS, KEY_OPENS, keyOpens, keyScopes } from "./words.js";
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

/** An empty name gives the old one back; a refused one stays typed with the reason under it. */
function useName(me: Me, security: Security | null, reload: () => void): NameField & { state: SaveState; asked: ReactNode } {
  const api = useAccountApi();
  const { store } = useApp();
  const refusal = useRefusal();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const [asking, setAsking] = useState<string | null>(null);
  const taken = (next: string): void => {
    store.renamed(next);
    reload();
    setDraft((now) => (now?.trim() === next ? null : now));
    setError(null);
    setState("saved");
  };
  const send = (): void => {
    if (draft === null || state === "saving" || asking !== null) return;
    const next = draft.trim();
    if (next === "" || next === me.name) {
      setDraft(null);
      setError(null);
      return;
    }
    if (security === null || proofMode(security) !== "none") return setAsking(next);
    setState("saving");
    api.rename(next).then(
      () => taken(next),
      (cause: unknown) => {
        const words = refusal(cause);
        setState("idle");
        if (words !== null) setError(words.charAt(0).toUpperCase() + words.slice(1));
      },
    );
  };
  const asked = asking !== null && (
    <Prove
      title={`Rename to ${asking}?`}
      label="Rename"
      security={security}
      username={me.name}
      onClose={() => (setAsking(null), setDraft(null))}
      run={async (proof) => {
        await api.rename(asking, proof);
        setAsking(null);
        taken(asking);
      }}
    />
  );
  return { value: draft ?? me.name, error, state, change: (next) => (setDraft(next), setError(null)), send, asked };
}

function ProfileBody({ me, reload }: { me: Me; reload: () => void }): ReactNode {
  const api = useAccountApi();
  const config = useLoad(() => api.config());
  const security = useLoad(() => api.security());
  // On leaving the field only: the server takes three names a day.
  useGoogleReturn();
  const held = security.data;
  const name = useName(me, held, reload);
  return (
    <SettingsBody title="Profile" actions={<SaveMark state={name.state} />}>
      <Profile me={me} picture={held?.picture ?? null} name={name} reload={security.reload} email={<Email me={me} security={held} config={config.data} reload={reload} />} />
      {name.asked}
      <AboutYou />
      <Commits />
      <SettingsGroup title="Sign-in">
        <SettingsCard>
          {held !== null && !held.hasPassword && held.google.linked !== null && !held.google.available ? <PasswordByLetter me={me} config={config.data} /> : <Password me={me} security={held} reload={reload} />}
          {held !== null && <GoogleRow security={held} me={me} reload={security.reload} />}
        </SettingsCard>
      </SettingsGroup>
      {held === null ? <Pending of={security} /> : <SecuritySections security={held} me={me} reload={security.reload} />}
      <Sessions me={me} security={security} />
      <Delete me={me} security={held} />
    </SettingsBody>
  );
}

type AccessTab = "programs" | "log" | "keys";

const WHOSE: { value: "mine" | "workspace"; label: string }[] = [{ value: "mine", label: "Mine" }, { value: "workspace", label: "Workspace" }];

export function AccessPage({ tab }: { tab: string | null }): ReactNode {
  const { state } = useApp();
  const workspace = state.workspace;
  const rights = rightsOf(workspace?.role);
  const [whose, setWhose] = useState<"mine" | "workspace">("mine");
  // A guest has nothing here but the keys.
  const guest = workspace?.role === "guest";
  const shown: AccessTab = guest || tab === "keys" ? "keys" : tab === "log" ? "log" : "programs";
  return (
    <SettingsBody title="Developer access">
      {!guest && (
        <div data-head-tabs="">
          <Inline gap="s" wrap justify="between">
            <Segments<AccessTab>
              label="Developer access"
              items={[{ value: "programs", label: "Connected programs" }, { value: "log", label: "Log" }, { value: "keys", label: "API keys" }]}
              value={shown}
              onChange={(next) => go(href.setting("access", next === "programs" ? undefined : next))}
            />
            {rights.settings && shown !== "keys" && <Segments label={shown === "log" ? "Whose calls" : "Whose programs"} items={WHOSE} value={whose} onChange={setWhose} />}
          </Inline>
        </div>
      )}
      {shown === "programs" && (rights.settings && whose === "workspace" ? <WorkspaceConnections w={workspace!.id} /> : <ConnectionsSection />)}
      {shown === "log" && <Calls key={whose} w={whose === "workspace" && rights.settings ? workspace!.id : null} />}
      {shown === "keys" && <Keys />}
    </SettingsBody>
  );
}

function Email({ me, security, config, reload }: { me: Me; security: Security | null; config: InstanceConfig | null; reload: () => void }): ReactNode {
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
      <FormGroup {...(!mail ? { note: "This server cannot send mail." } : unconfirmed ? { note: "Open the link we sent to confirm it." } : held === null ? { note: "Needed to reset your own password." } : {})}>
        <FormRow label="Email">
          <Text tone="muted" truncate>{held ?? "No address"}</Text>
          {unconfirmed && <Badge tone="strong">unconfirmed</Badge>}
          {mail && unconfirmed && <Button size="sm" onClick={() => open(held)}>Send the link again</Button>}
          {mail && <Button size="sm" onClick={() => open("")}>{held === null ? "Add address" : "Change"}</Button>}
        </FormRow>
      </FormGroup>
      {asking && (
        <Prove
          title={held === null ? "Add an address" : "Email address"}
          label="Send a link"
          security={security}
          username={me.name}
          ready={address.trim() !== ""}
          onClose={() => setAsking(false)}
          run={async (proof) => {
            await api.setEmail(address.trim(), proof);
            toast("ok", "Check that address for a link.");
            setAsking(false);
            reload();
          }}
        >
          <TextField label="Address" type="email" autoComplete="email" value={address} onChange={setAddress} autoFocus />
        </Prove>
      )}
    </>
  );
}

function Password({ me, security, reload }: { me: Me; security: Security | null; reload: () => void }): ReactNode {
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
        <Prove
          title={first ? "Set a password" : "Change password"}
          label={first ? "Set password" : "Change password"}
          security={security}
          username={me.name}
          ready={next !== "" && again !== "" && problem === null}
          onClose={() => setAsking(false)}
          run={async (proof) => {
            await api.changePassword(proof, next);
            toast("ok", "Password changed.");
            setAsking(false);
            reload();
          }}
        >
          <TextField label="New password" type="password" autoComplete="new-password" value={next} onChange={setNext} hint={problem === null ? `At least ${PASSWORD_MIN} characters.` : passwordProblemText(problem)} autoFocus />
          <TextField label="New password again" type="password" autoComplete="new-password" value={again} onChange={setAgain} />
          {!first && <Text role="small" tone="muted" as="p">Changing it signs out other devices.</Text>}
        </Prove>
      )}
    </>
  );
}

function Sessions({ me, security }: { me: Me; security: Loaded<Security> }): ReactNode {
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
          {rows.data.length === 0 && <ListRow title={<Text tone="muted">Signed in with an API key: there is nothing to end.</Text>} />}
          {rows.data.map((row) => (
            <SessionRow key={row.id} row={row} onEnd={() => setEnding(row.id)} />
          ))}
        </SettingsCard>
      )}
      {ending !== null && (
        <Prove
          title={one === undefined ? "Sign out all others?" : `Sign out ${sessionName(one)}?`}
          label="Sign out"
          danger={LogOut}
          security={security.data}
          username={me.name}
          onClose={() => setEnding(null)}
          run={async (proof) => {
            if (ending === "others") {
              const count = await api.revokeOtherSessions(proof);
              toast("ok", count === 1 ? "1 other sign-in ended." : `${count} other sign-ins ended.`);
            } else {
              await api.revokeSession(ending, proof);
              toast("ok", "Signed out.");
            }
            setEnding(null);
            rows.reload();
          }}
        >
          <Text tone="muted" as="p">It has to sign in again with the password.</Text>
        </Prove>
      )}
    </SettingsGroup>
  );
}

function SessionRow({ row, onEnd }: { row: SessionRecord; onEnd: () => void }): ReactNode {
  const place = sessionPlace(row);
  return (
    <ListRow
      title={
        <Inline gap="xs">
          <span className="min-w-0 truncate" title={row.userAgent ?? undefined}>{sessionName(row)}</span>
          {row.current && <Badge tone="strong">this device</Badge>}
        </Inline>
      }
      note={
        <>
          {place !== null && <Text role="small" mono>{place} · </Text>}
          {row.current ? "in use" : `last used ${shortDuration(Math.max(0, Date.now() - row.lastSeenAt))} ago`}
        </>
      }
      menu={!row.current && <RowActions label={`Actions for ${sessionName(row)}`} items={[{ kind: "act", label: "Sign out…", danger: true, onPick: onEnd }]} />}
    />
  );
}

const choices = (names: Record<string, string>): { value: string; label: string }[] => Object.entries(names).map(([value, label]) => ({ value, label }));

/** Mirrors the control plane's `MAX_KEYS_PER_USER`. */
const MAX_KEYS = 10;

const LIMIT_WORDS = `${MAX_KEYS} of ${MAX_KEYS}; revoke one first.`;
const NEW_KEY = href.setting("access", "keys/new");
const NEW_KEY_BACK = href.setting("access", "keys");

function Keys(): ReactNode {
  const api = useAccountApi();
  const { store, state } = useApp();
  const refusal = useRefusal();
  const keys = useLoad(async () => orderKeys(await api.keys()));
  const workspaces: Record<string, string> = Object.fromEntries(state.workspaces.map((one) => [one.id, one.name]));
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
      action={
        <Inline gap="xs" wrap justify="end">
          {live >= MAX_KEYS && <Text role="small" tone="muted">{LIMIT_WORDS}</Text>}
          <Button size="sm" disabled={keys.data === null || live >= MAX_KEYS} onClick={() => go(NEW_KEY)}>New key</Button>
        </Inline>
      }
    >
      {keys.data === null ? (
        <Pending of={keys} />
      ) : (
        <SettingsCard>
          {keys.data.length === 0 && <ListRow title={<Text tone="muted">No keys yet.</Text>} />}
          {keys.data.map((key) => (
            <ListRow
              key={key.id}
              title={<Text tone={key.revokedAt === null ? "fg" : "faint"} truncate>{key.revokedAt === null ? key.name : <s>{key.name}</s>}</Text>}
              note={
                <Stack gap="none">
                  <Text role="caption" tone="faint" truncate>
                    {keyOpens(key.scopes)} · {key.workspaceId === null ? "all workspaces" : (workspaces[key.workspaceId] ?? "another workspace")}
                    {key.expiresAt === null ? " · no end" : !key.expired && ` · ends ${day(key.expiresAt)}`}
                  </Text>
                  <Text role="caption" tone="faint" truncate>
                    <Text role="caption" tone="faint" mono>rk_{key.prefix}…</Text> · made {day(key.createdAt)}
                    {typeof key.lastUsedAt === "number" && ` · last used ${day(key.lastUsedAt)}`}
                    {mine(key) && " · this browser"}
                  </Text>
                </Stack>
              }
              menu={key.revokedAt === null ? <RowActions label={`Actions for ${key.name}`} items={[{ kind: "act", label: "Revoke…", danger: true, onPick: () => setRevoking(key) }]} /> : <Badge>revoked</Badge>}
            >
              {key.expired && <Text role="small" tone="danger" weight={500}>Ended</Text>}
            </ListRow>
          ))}
        </SettingsCard>
      )}
      {revoking !== null && (
        <ConfirmAct title={`Revoke ${revoking.name}?`} words={mine(revoking) ? "It opens this browser, so you are signed out." : "A program using it stops working."} act="Revoke" icon={KeyRound} onAct={() => revoke(revoking)} onClose={() => setRevoking(null)} />
      )}
    </SettingsGroup>
  );
}

/** `settings/access/keys/new`: what the key is to be, then the key, shown once, and how it is used. */
export function NewKeyPage(): ReactNode {
  const api = useAccountApi();
  const me = useLoad(() => api.me());
  return (
    <SubPage title="New API key" back={NEW_KEY_BACK} name="API keys">
      {me.data === null ? <Pending of={me} /> : <NewKey me={me.data} />}
    </SubPage>
  );
}

function NewKey({ me }: { me: Me }): ReactNode {
  const api = useAccountApi();
  const { store, state } = useApp();
  const refusal = useRefusal();
  const keys = useLoad(() => api.keys());
  const [name, setName] = useState("");
  const [ends, setEnds] = useState<keyof typeof KEY_ENDS>("90");
  const [opens, setOpens] = useState<keyof typeof KEY_OPENS>("full");
  const [workspace, setWorkspace] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minted, setMinted] = useState<{ key: string; everything: boolean; address: string | null } | null>(null);
  const workspaces: Record<string, string> = { "": "All", ...Object.fromEntries(state.workspaces.map((one) => [one.id, one.name])) };
  const full = (keys.data?.filter((key) => key.revokedAt === null && !key.expired).length ?? 0) >= MAX_KEYS;
  const ready = !busy && !full && name.trim() !== "";
  const proof = useProof({ ready, act: (made) => make(made), refused: error });
  const can = ready && proof.given;
  if (minted !== null) return <Made value={minted.key} everything={minted.everything} address={minted.address} />;

  async function make(given?: Proof): Promise<void> {
    if (given === undefined && !can) return;
    setBusy(true);
    setError(null);
    try {
      const everything = opens === "full";
      const wanted = { name: name.trim(), days: Number(ends), scopes: keyScopes(opens), workspaceId: workspace === "" ? null : workspace };
      const { apiKey } = await api.mintKey(given ?? proof.make(), wanted);
      // Read after the key: a failure here must not lose what is shown once.
      const address = everything ? null : await store.client.connections.list(null).then((held) => held.address, () => null);
      setMinted({ key: apiKey, everything, address });
    } catch (cause) {
      setError(refusal(cause, changePasswordError));
      setBusy(false);
    }
  }
  const row = <T extends string>(label: string, names: Record<string, string>, value: T, set: (next: T) => void): ReactNode => (
    <FormRow label={label}>
      <QuietPick label={label} value={value} items={choices(names) as { value: T; label: string }[]} onChange={set} look="words" align="right" trigger={<span>{names[value]}</span>} />
    </FormRow>
  );
  return (
    <Form onSubmit={() => void make()} busy={busy} {...(proof.password && { username: me.name })}>
      <Stack gap="s">
        <FormGroup>
          <TextRow label="Name" value={name} onChange={(next) => setName(next.slice(0, 64))} autoFocus />
          {row("Ends after", KEY_ENDS, ends, setEnds)}
          {row("What it opens", KEY_OPENS, opens, setOpens)}
          {row("Workspace", workspaces, workspace, setWorkspace)}
          {proof.row}
        </FormGroup>
        {proof.more}
        {proof.row === null && error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
        <KitButton wide kind="finish" type="submit" busy={busy} disabled={!can}>Create key</KitButton>
        {full && <Text role="small" tone="muted" as="p">{LIMIT_WORDS}</Text>}
      </Stack>
    </Form>
  );
}

function Made({ value, everything, address }: { value: string; everything: boolean; address: string | null }): ReactNode {
  const use = everything || address !== null ? keyUse(everything, window.location.origin, address ?? "", value) : null;
  return (
    <Stack gap="s">
      <Text as="p">Copy the key now: it is shown once.</Text>
      <Copied what="the key" text={value} />
      <Text role="small" tone="muted" as="p">{everything ? "For the reemoat command" : "For a program set up by a file"}</Text>
      {use === null ? <Text tone="muted" as="p">This server has no public address set for programs outside.</Text> : <Copied what={everything ? "the two lines" : "the set-up"} text={use} />}
      <KitButton wide kind="finish" onClick={() => go(NEW_KEY_BACK)}>Done</KitButton>
    </Stack>
  );
}

function Delete({ me, security }: { me: Me; security: Security | null }): ReactNode {
  const api = useAccountApi();
  const { store } = useApp();
  const [asking, setAsking] = useState(false);
  const [owned, setOwned] = useState<Owned[] | null>(null);
  const open = (): void => {
    setOwned(null);
    setAsking(true);
    // Said before the password is asked; a failure leaves the delete itself to refuse.
    store.client.soleOwned().then(setOwned, () => setOwned([]));
  };
  return (
    <SettingsGroup title="Danger zone">
      <SettingsCard>
        <SettingRow label="Delete account" note="Your sign-ins and API keys go, and your machines leave this server. This cannot be undone.">
          <DangerButton size="sm" icon={Trash2} onClick={open}>Delete account</DangerButton>
        </SettingRow>
      </SettingsCard>
      {asking && owned !== null && owned.length > 0 && (
        <Dialog title={`Delete ${me.name}?`} width="sm" onClose={() => setAsking(false)}>
          <DialogHead />
          <DialogBody>
            <Stack gap="xs">
              <Text as="p">You are the only owner here. Make somebody else an owner first.</Text>
              <SoleOwner workspaces={owned} onClose={() => setAsking(false)} />
            </Stack>
          </DialogBody>
          <DialogFoot>
            <KitButton kind="quiet" onClick={() => setAsking(false)}>Close</KitButton>
          </DialogFoot>
        </Dialog>
      )}
      {asking && owned?.length === 0 && (
        <Prove
          title={`Delete ${me.name}?`}
          label="Delete account"
          danger={Trash2}
          security={security}
          username={me.name}
          words={deleteAccountError}
          onClose={() => setAsking(false)}
          run={async (proof) => {
            await api.deleteAccount(proof).catch((cause: unknown) => {
              const now = ownedOf(cause);
              if (now !== null) setOwned(now);
              throw cause;
            });
            // The next account to sign in here would be sent to a workspace it may not have.
            go("#/");
            await store.signOut();
          }}
        >
          <Text as="p">
            This deletes the account {me.name}, its sign-ins and API keys, and takes its machines off this server. You can no longer open any of its workspaces.
            Conversations and files stay on those machines. It cannot be undone.
          </Text>
        </Prove>
      )}
    </SettingsGroup>
  );
}
