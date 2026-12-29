import { Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ageText } from "../../account.js";
import type { Proof, Security } from "../../cp.js";
import { googleErrorText, googleProof, googleReturn, spendGoogleProof } from "../../googleReturn.js";
import { errorText } from "../../http.js";
import { mailUsable, type InstanceConfig } from "../../instance.js";
import { Badge, Button, LINK, RowAction, RowMenu } from "../../ui/bits";
import { Button as KitButton, Card, COPY_FAILED, copyText, Dialog, DialogBody, DialogFoot, DialogHead, Inline, ListRow, Stack, Text } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import type { Me } from "../../wire.js";
import { passkeyCancelled, passkeysSupported } from "../../webauthn.js";
import { useApp } from "../context.js";
import { QrCode } from "../messengers/QrCode.js";
import { day } from "../parts.js";
import { SettingRow, SettingsCard, SettingsGroup } from "../settings/kit.js";
import { href } from "../route.js";
import { Ask, TextField, useAccountApi } from "./bits.js";
import { saveBlob } from "../../ui/download.js";

interface Shared {
  security: Security;
  me: Me;
  reload: () => void;
}

/** Google is another site's address, so it is a link to follow rather than a place the page sends you. */
const Away = ({ url }: { url: string }): ReactNode => (
  <Text>
    <a href={url} rel="noreferrer" className={`tap ${LINK}`}>
      Continue at Google
    </a>
  </Text>
);

/** What the person is asked for before a change to how they get in: the second factor once there is one. */
function Prove({
  title,
  label,
  security,
  me,
  danger = false,
  ready = true,
  run,
  onClose,
  children,
}: {
  title: string;
  label: string;
  security: Security;
  me: Me;
  danger?: boolean;
  ready?: boolean;
  run: (proof: Proof) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}): ReactNode {
  const api = useAccountApi();
  const { extras } = useApp();
  const { on, totp, methods } = security.twoFactor;
  const [recovery, setRecovery] = useState(!totp);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [away, setAway] = useState<string | null>(null);
  const mode = on ? (recovery ? "recovery" : "totp") : security.hasPassword ? "password" : "google";
  const confirmed = mode === "google" ? googleProof() : null;
  const given = mode === "google" ? confirmed !== null : typed.trim() !== "";
  const proof = (): Proof => {
    if (mode === "password") return { kind: "password", password: typed };
    if (mode === "google") return { kind: "google", code: confirmed ?? "" };
    return { kind: mode, code: typed.trim() };
  };
  const act = (made: Proof): Promise<unknown> => {
    if (made.kind === "google") spendGoogleProof();
    return run(made);
  };
  const failed = (cause: unknown): void => {
    if (!passkeyCancelled(cause)) setError(errorText(cause));
  };
  const withPasskey = (): void => {
    setError(null);
    void api.proofPasskey().then(act).catch(failed);
  };
  const withGoogle = (): void => {
    setError(null);
    void api.googleStart("proof", undefined, href.account).then(({ url }) => setAway(url === "" ? null : url), failed);
  };

  return (
    <Ask title={title} label={label} {...(mode === "password" && { username: me.name })} words={errorText} ready={ready && given} {...(danger && { danger: Trash2 })} onClose={onClose} run={() => act(proof())}>
      {children}
      {mode === "password" && (
        <TextField label="Your password" type="password" autoComplete="current-password" value={typed} onChange={setTyped} />
      )}
      {(mode === "totp" || mode === "recovery") && (
        <>
          <TextField label={mode === "totp" ? "Code from your authenticator app" : "Recovery code"} autoComplete="one-time-code" value={typed} onChange={setTyped} />
          <Inline gap="xs" wrap>
            {methods.includes("passkey") && (passkeysSupported() || extras !== null) && <Button size="sm" disabled={!ready} onClick={withPasskey}>Confirm with a passkey</Button>}
            {totp && (
              <Button
                size="sm"
                onClick={() => {
                  setTyped("");
                  setRecovery(!recovery);
                }}
              >
                {recovery ? "Use the authenticator app" : "Use a recovery code"}
              </Button>
            )}
          </Inline>
        </>
      )}
      {mode === "google" &&
        (confirmed !== null ? (
          <Text tone="muted" as="p">Confirmed with Google.</Text>
        ) : (
          <div>{away === null ? <Button size="sm" onClick={withGoogle}>Confirm with Google</Button> : <Away url={away} />}</div>
        ))}
      {error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
    </Ask>
  );
}

/** Shown once, so nothing but its own button closes it. */
const Codes = ({ codes, onClose }: { codes: string[]; onClose: () => void }): ReactNode => (
  <Dialog title="Recovery codes" width="sm" onClose={() => {}}>
    <DialogHead closable={false} />
    <DialogBody>
      <Stack gap="s">
        <Text as="p" wrap>Shown once. Each works one time, in place of the second step.</Text>
        <Card>
          <Text as="p" mono wrap>
            {codes.map((code) => (
              <span key={code} className="block">{code}</span>
            ))}
          </Text>
        </Card>
      </Stack>
    </DialogBody>
    <DialogFoot>
      <KitButton kind="primary" wide onClick={onClose}>Close</KitButton>
      <KitButton kind="quiet" onClick={() => void copyText(codes.join("\n")).then((ok) => toast(ok ? "ok" : "error", ok ? "Copied." : COPY_FAILED))}>Copy</KitButton>
      <KitButton kind="quiet" onClick={() => void saveBlob(new Blob([`${codes.join("\n")}\n`]), "reemoat-recovery-codes.txt")}>Download</KitButton>
    </DialogFoot>
  </Dialog>
);

function Authenticator({ security, me, reload }: Shared): ReactNode {
  const api = useAccountApi();
  const { available, on, totp, recoveryLeft } = security.twoFactor;
  const [asking, setAsking] = useState<"setup" | "remove" | "codes" | null>(null);
  const [enrolling, setEnrolling] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const close = (): void => setAsking(null);
  const done = (said: string): void => {
    toast("ok", said);
    close();
    reload();
  };
  return (
    <>
      <SettingRow label="Authenticator app" note={totp ? "A code from your phone." : available ? "A code from your phone, asked for after your password." : "Not offered by this server."}>
        {totp ? <Button size="sm" onClick={() => setAsking("remove")}>Remove</Button> : available && <Button size="sm" onClick={() => setAsking("setup")}>Set up</Button>}
      </SettingRow>
      {on && (
        <SettingRow label="Recovery codes" note={recoveryLeft <= 2 ? `${recoveryLeft} left. Running low.` : `${recoveryLeft} left`}>
          <Button size="sm" onClick={() => setAsking("codes")}>New codes</Button>
        </SettingRow>
      )}
      {asking === "setup" && (
        <Prove
          title="Set up an authenticator app"
          label="Continue"
          security={security}
          me={me}
          onClose={close}
          run={async (proof) => {
            setEnrolling(await api.totpBegin(proof));
            setCode("");
            close();
          }}
        />
      )}
      {enrolling !== null && (
        <Ask
          title="Scan with your authenticator app"
          label="Turn on"
          words={errorText}
          ready={code.trim().length === 6}
          onClose={() => setEnrolling(null)}
          run={async () => {
            const added = await api.totpConfirm(code.trim());
            setEnrolling(null);
            setCodes(added.recoveryCodes ?? null);
            done("The authenticator app is on.");
          }}
        >
          <QrCode text={enrolling.uri} label="Code for your authenticator app" />
          <Text role="small" tone="muted" as="p">
            Or type this key into the app: <Text role="small" mono wrap>{enrolling.secret}</Text>
          </Text>
          <TextField label="The six digits it shows" autoComplete="one-time-code" value={code} onChange={setCode} autoFocus />
        </Ask>
      )}
      {asking === "remove" && (
        <Prove title="Remove the authenticator app?" label="Remove" danger security={security} me={me} onClose={close} run={async (proof) => {
          await api.totpRemove(proof);
          done("The authenticator app is removed.");
        }} />
      )}
      {asking === "codes" && (
        <Prove title="Make new recovery codes?" label="Make new codes" security={security} me={me} onClose={close} run={async (proof) => {
          const made = await api.renewRecoveryCodes(proof);
          setCodes(made.recoveryCodes);
          done("The old codes no longer work.");
        }} />
      )}
      {codes !== null && <Codes codes={codes} onClose={() => setCodes(null)} />}
    </>
  );
}

function Passkeys({ security, me, reload }: Shared): ReactNode {
  const api = useAccountApi();
  const { extras } = useApp();
  const { available, list, limit } = security.passkeys;
  const usable = passkeysSupported() || extras !== null;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const removed = list.find((one) => one.id === removing);
  if (!available) return null;
  return (
    <>
      <SettingRow label="Passkeys" note={!usable ? "This browser has no passkeys." : "Sign in with your fingerprint, face or a security key."}>
        <Button size="sm" disabled={!usable || list.length >= limit} onClick={() => {
          setName("");
          setAdding(true);
        }}>Add passkey</Button>
      </SettingRow>
      {list.length > 0 && (
        <>
          {list.map((one) => (
            <ListRow
              key={one.id}
              title={<Text truncate>{one.name}</Text>}
              note={
                <>
                  added {day(one.createdAt)}
                  {one.lastUsedAt === null ? " · not used yet" : ` · last used ${ageText(Date.now() - one.lastUsedAt)} ago`}
                </>
              }
            >
              <Button size="sm" onClick={() => {
                setName(one.name);
                setRenaming(one.id);
              }}>Rename</Button>
              <Button size="sm" onClick={() => setRemoving(one.id)}>Remove</Button>
            </ListRow>
          ))}
        </>
      )}
      {adding && (
        <Prove title="Add a passkey" label="Add passkey" security={security} me={me} ready={name.trim() !== ""} onClose={() => setAdding(false)} run={async (proof) => {
          const added = await api.addPasskey(proof, name.trim());
          setCodes(added.recoveryCodes ?? null);
          setAdding(false);
          toast("ok", "Passkey added.");
          reload();
        }}>
          <TextField label="What to call it" value={name} onChange={setName} placeholder="Laptop" autoFocus />
        </Prove>
      )}
      {renaming !== null && (
        <Ask title="Rename passkey" label="Save" words={errorText} ready={name.trim() !== ""} onClose={() => setRenaming(null)} run={async () => {
          await api.renamePasskey(renaming, name.trim());
          setRenaming(null);
          reload();
        }}>
          <TextField label="Name" value={name} onChange={setName} autoFocus />
        </Ask>
      )}
      {removed !== undefined && (
        <Prove title={`Remove ${removed.name}?`} label="Remove" danger security={security} me={me} onClose={() => setRemoving(null)} run={async (proof) => {
          await api.removePasskey(removed.id, proof);
          setRemoving(null);
          toast("ok", "Passkey removed.");
          reload();
        }}>
          <Text tone="muted" as="p">It stops working here. Delete it from your device or password manager too.</Text>
        </Prove>
      )}
      {codes !== null && <Codes codes={codes} onClose={() => setCodes(null)} />}
    </>
  );
}

export function GoogleRow({ security, me, reload }: Shared): ReactNode {
  const api = useAccountApi();
  const [asking, setAsking] = useState<"link" | "unlink" | null>(null);
  const [away, setAway] = useState<string | null>(null);
  const { linked, available } = security.google;
  if (!available && linked === null) return null;
  return (
    <>
      <SettingRow label="Google" {...(linked !== null && { note: `${linked.email ?? "Linked"}. You can sign in with it.` })}>
        {away !== null && <Away url={away} />}
        <Button size="sm" onClick={() => setAsking(linked === null ? "link" : "unlink")}>{linked === null ? "Link Google account" : "Unlink"}</Button>
      </SettingRow>
      {asking === "link" && (
        <Prove title="Link a Google account" label="Continue to Google" security={security} me={me} onClose={() => setAsking(null)} run={async (proof) => {
          const { url } = await api.googleStart("link", proof, href.account);
          setAway(url === "" ? null : url);
          setAsking(null);
          reload();
        }} />
      )}
      {asking === "unlink" && (
        <Prove title="Unlink Google?" label="Unlink" danger security={security} me={me} onClose={() => setAsking(null)} run={async (proof) => {
          await api.googleUnlink(proof);
          setAsking(null);
          toast("ok", "Google is unlinked.");
          reload();
        }} />
      )}
    </>
  );
}

/** An account made through Google has no password, and only a reset letter gives it one. */
export function PasswordByLetter({ me, config }: { me: Me; config: InstanceConfig | null }): ReactNode {
  const api = useAccountApi();
  const [busy, setBusy] = useState(false);
  const address = typeof me.email === "string" && me.email !== "" ? me.email : null;
  const can = mailUsable(config) && address !== null;
  return (
    <SettingRow label="Password" note={can ? "Not set. You sign in with Google." : "Not set. You sign in with Google, and this server cannot send the letter that sets a password."}>
      {can && (
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api.sendReset(address).then(
              () => toast("ok", `A link to set one was sent to ${address}.`),
              (cause: unknown) => {
                setBusy(false);
                toast("error", errorText(cause));
              },
            );
          }}
        >
          Send a link to set one
        </Button>
      )}
    </SettingRow>
  );
}

/** What the trip to Google came back with, said once. */
export function useGoogleReturn(): void {
  useEffect(() => {
    const back = googleReturn("linked", "error");
    if (back !== null) toast(back.kind === "error" ? "error" : "ok", back.kind === "error" ? googleErrorText(back.value) : "Google is linked.");
    else if (googleProof() !== null) toast("ok", "Confirmed with Google. Now do it again.");
  }, []);
}

export function SecuritySections(shared: Shared): ReactNode {
  const api = useAccountApi();
  const [off, setOff] = useState(false);
  const { security, me, reload } = shared;
  const { on } = security.twoFactor;
  const passkeys = security.passkeys.available;
  return (
    <SettingsGroup
      title="Two-step verification"
      note={on ? `Signing in asks for a second step: your app, ${passkeys ? "a passkey, " : ""}or a recovery code.`.replace(", or", " or") : undefined}
      action={
        on && (
          <Inline gap="xs">
            <Badge tone="strong">On</Badge>
            <RowMenu label="Two-step verification">
              {(close) => (
                <RowAction
                  label="Turn off two-step verification"
                  danger
                  onClick={() => {
                    close();
                    setOff(true);
                  }}
                />
              )}
            </RowMenu>
          </Inline>
        )
      }
    >
      <SettingsCard>
        <Passkeys {...shared} />
        <Authenticator {...shared} />
      </SettingsCard>
      {off && (
        <Prove title="Turn off two-step verification?" label="Turn off" danger security={security} me={me} onClose={() => setOff(false)} run={async (proof) => {
          await api.disableSecondFactor(proof);
          toast("ok", "Two-step verification is off.");
          setOff(false);
          reload();
        }}>
          <Text tone="muted" as="p">{passkeys ? "The authenticator app, your passkeys and the recovery codes go." : "The authenticator app and the recovery codes go."}</Text>
        </Prove>
      )}
    </SettingsGroup>
  );
}
