import { Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ageText } from "../../account.js";
import type { Proof, Security } from "../../cp.js";
import { googleErrorText, googleProof, googleReturn, spendGoogleProof } from "../../googleReturn.js";
import { errorText } from "../../http.js";
import { mailUsable, type InstanceConfig } from "../../instance.js";
import { Badge, Button, LINK } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import type { Me } from "../../wire.js";
import { passkeyCancelled, passkeysSupported } from "../../webauthn.js";
import { useApp } from "../context.js";
import { QrCode } from "../messengers/QrCode.js";
import { day } from "../parts.js";
import { Section } from "../people/TeamPage.js";
import { href } from "../route.js";
import { Ask, ROW, Secret, TextField, useAccountApi } from "./bits.js";

interface Shared {
  security: Security;
  me: Me;
  reload: () => void;
}

/** Google is another site's address, so it is a link to follow rather than a place the page sends you. */
const Away = ({ url }: { url: string }): ReactNode => (
  <a href={url} rel="noreferrer" className={`tap text-sm ${LINK}`}>
    Continue at Google
  </a>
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
    <Ask title={title} label={label} words={errorText} ready={ready && given} {...(danger && { danger: Trash2 })} onClose={onClose} run={() => act(proof())}>
      {children}
      {mode === "password" && (
        <>
          <input type="text" name="username" autoComplete="username" value={me.name} readOnly tabIndex={-1} className="sr-only" />
          <TextField label="Your password" type="password" autoComplete="current-password" value={typed} onChange={setTyped} />
        </>
      )}
      {(mode === "totp" || mode === "recovery") && (
        <>
          <TextField label={mode === "totp" ? "Code from your authenticator app" : "Recovery code"} autoComplete="one-time-code" value={typed} onChange={setTyped} />
          <div className="flex flex-wrap gap-2">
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
          </div>
        </>
      )}
      {mode === "google" &&
        (confirmed !== null ? (
          <p className="text-sm text-muted">Confirmed with Google.</p>
        ) : (
          <div>{away === null ? <Button size="sm" onClick={withGoogle}>Confirm with Google</Button> : <Away url={away} />}</div>
        ))}
      {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
    </Ask>
  );
}

const Codes = ({ codes, onClose }: { codes: string[]; onClose: () => void }): ReactNode => (
  <Secret title="Recovery codes" value={codes.join("\n")} note="Shown once. Each works one time, in place of the second step. Keep them somewhere safe." onClose={onClose} />
);

function TwoStep({ security, me, reload }: Shared): ReactNode {
  const api = useAccountApi();
  const { available, on, totp, recoveryLeft } = security.twoFactor;
  const [asking, setAsking] = useState<"setup" | "remove" | "codes" | "off" | null>(null);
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
    <Section title="Two-step sign-in">
      <div className={ROW}>
        <span className="min-w-0 flex-1 text-sm">Authenticator app</span>
        {totp ? <Badge tone="strong">on</Badge> : <span className="text-xs text-muted">{available ? "off" : "not offered by this server"}</span>}
        {totp ? <Button size="sm" onClick={() => setAsking("remove")}>Remove</Button> : available && <Button size="sm" onClick={() => setAsking("setup")}>Set up</Button>}
      </div>
      {on && (
        <div className={ROW}>
          <span className="min-w-0 flex-1 text-sm">Recovery codes</span>
          <span className="text-xs text-muted">{recoveryLeft} left</span>
          <Button size="sm" onClick={() => setAsking("codes")}>New codes</Button>
        </div>
      )}
      <p className="mt-1 text-xs text-muted">
        {on ? "Signing in asks for a second step: your app, a passkey or a recovery code." : "A code from your phone, asked for after your password."}
      </p>
      {on && (
        <div className="mt-2 flex justify-end">
          <Button size="sm" onClick={() => setAsking("off")}>Turn off two-step sign-in</Button>
        </div>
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
          <p className="text-xs text-muted">
            Or type this key into the app: <span className="font-mono wrap-anywhere text-fg">{enrolling.secret}</span>
          </p>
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
      {asking === "off" && (
        <Prove title="Turn off two-step sign-in?" label="Turn off" danger security={security} me={me} onClose={close} run={async (proof) => {
          await api.disableSecondFactor(proof);
          done("Two-step sign-in is off.");
        }}>
          <p className="text-sm text-muted">The authenticator app, your passkeys and the recovery codes go.</p>
        </Prove>
      )}
      {codes !== null && <Codes codes={codes} onClose={() => setCodes(null)} />}
    </Section>
  );
}

function Passkeys({ security, me, reload }: Shared): ReactNode {
  const api = useAccountApi();
  const { extras } = useApp();
  const { available, list, limit } = security.passkeys;
  const usable = available && (passkeysSupported() || extras !== null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const removed = list.find((one) => one.id === removing);
  return (
    <Section title="Passkeys">
      {list.length === 0 ? (
        <p className="text-sm text-muted">No passkeys yet.</p>
      ) : (
        <ul>
          {list.map((one) => (
            <li key={one.id} className={ROW}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{one.name}</span>
                <span className="block text-2xs text-faint">
                  added {day(one.createdAt)}
                  {one.lastUsedAt !== null && ` · last used ${ageText(Date.now() - one.lastUsedAt)} ago`}
                </span>
              </span>
              <Button size="sm" onClick={() => {
                setName(one.name);
                setRenaming(one.id);
              }}>Rename</Button>
              <Button size="sm" onClick={() => setRemoving(one.id)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-muted">
          {!available ? "Passkeys need this server at an https address." : !usable ? "This browser has no passkeys." : "Sign in with your fingerprint, face or a security key."}
        </p>
        <Button size="sm" className="shrink-0" disabled={!usable || list.length >= limit} onClick={() => {
          setName("");
          setAdding(true);
        }}>Add passkey</Button>
      </div>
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
          <p className="text-sm text-muted">It stops working here. Delete it from your device or password manager too.</p>
        </Prove>
      )}
      {codes !== null && <Codes codes={codes} onClose={() => setCodes(null)} />}
    </Section>
  );
}

function Google({ security, me, reload }: Shared): ReactNode {
  const api = useAccountApi();
  const [asking, setAsking] = useState<"link" | "unlink" | null>(null);
  const [away, setAway] = useState<string | null>(null);
  const { linked, available } = security.google;
  if (!available && linked === null) return null;
  return (
    <Section title="Google">
      <div className={ROW}>
        <span className="min-w-0 flex-1 truncate text-sm">{linked === null ? "Not linked" : (linked.email ?? "Linked")}</span>
        <Button size="sm" onClick={() => setAsking(linked === null ? "link" : "unlink")}>{linked === null ? "Link Google account" : "Unlink"}</Button>
      </div>
      <p className="mt-1 text-xs text-muted">{linked === null ? "Sign in with a Google account as well." : "You can sign in with this Google account."}</p>
      {away !== null && (
        <p className="mt-2">
          <Away url={away} />
        </p>
      )}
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
    </Section>
  );
}

/** An account made through Google has no password, and only a reset letter gives it one. */
export function PasswordByLetter({ me, config }: { me: Me; config: InstanceConfig | null }): ReactNode {
  const api = useAccountApi();
  const [busy, setBusy] = useState(false);
  const address = typeof me.email === "string" && me.email !== "" ? me.email : null;
  const can = mailUsable(config) && address !== null;
  return (
    <Section title="Password">
      <div className={ROW}>
        <span className="min-w-0 flex-1 text-sm">Not set</span>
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
      </div>
      <p className="mt-1 text-xs text-muted">{can ? "You sign in with Google." : "You sign in with Google. This server cannot send the letter that sets a password."}</p>
    </Section>
  );
}

export function SecuritySections(shared: Shared): ReactNode {
  // What the trip to Google came back with, said once.
  useEffect(() => {
    const back = googleReturn("linked", "error");
    if (back !== null) toast(back.kind === "error" ? "error" : "ok", back.kind === "error" ? googleErrorText(back.value) : "Google is linked.");
    else if (googleProof() !== null) toast("ok", "Confirmed with Google. Now do it again.");
  }, []);
  return (
    <>
      <TwoStep {...shared} />
      <Passkeys {...shared} />
      <Google {...shared} />
    </>
  );
}
