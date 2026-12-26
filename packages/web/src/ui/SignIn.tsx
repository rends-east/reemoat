import { ChevronLeft } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { signInError, signInReady } from "../account";
import { askSecondStep, googleSignIn, instanceConfig, passkeySignIn, SecondStepLeft, secondStepPasskey, type SecondAnswer, type SecondStep } from "../cp";
import { googleErrorText, googleReturn } from "../googleReturn";
import { gateNotice, showsGateLink } from "../gate";
import { errorText } from "../http";
import { controlPlaneOrigin, nativeBoot } from "../native";
import { signInAuth } from "../signInAuth";
import { signInExits } from "../slot";
import type { InstanceConfig } from "../instance";
import { passkeyCancelled, passkeysSupported } from "../webauthn";
import { useBackAccount } from "./backAccount";
import { Button, FIELD, Icon, LINK } from "./bits";
import { FIELD_LABEL } from "./kit/Field";

interface Asked {
  step: SecondStep;
  failed: unknown;
  answer: (answer: SecondAnswer | null) => void;
  sending: boolean;
}

/** A real form with the username field before the password field: password managers key on the autocomplete tokens and that order. */
export function SignIn({
  notice,
  config,
}: {
  notice: string | null;
  /** What this instance allows, or null while unknown; showsGateLink fails open on null. */
  config: InstanceConfig | null;
}): ReactNode {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Under the shell this page's origin is not the server, so the doors are built from the control plane's origin.
  const authority = controlPlaneOrigin();
  // Each way off exists only where its far side does, per signInExits in slot.ts.
  // The back account is asked of the host, not read from boot: accounts may have changed since.
  const back = useBackAccount();
  const exits = signInExits(nativeBoot(), back === undefined ? undefined : (back?.key ?? null));

  const [asked, setAsked] = useState<Asked | null>(null);
  const [loaded, setLoaded] = useState<InstanceConfig | null>(null);
  // Neither way works from the shell's own window: Google returns to a browser, and a passkey belongs to the server's address.
  const ways = nativeBoot() === null ? (config ?? loaded) : null;

  const attempt = (work: () => Promise<unknown>): void => {
    setBusy(true);
    setError(null);
    void work()
      .catch((cause: unknown) => {
        if (!(cause instanceof SecondStepLeft) && !passkeyCancelled(cause)) setError(signInError(cause));
      })
      .finally(() => {
        setBusy(false);
        setAsked(null);
      });
  };

  useEffect(() => askSecondStep((step, failed) => new Promise((answer) => setAsked({ step, failed, answer, sending: false }))), []);
  useEffect(() => {
    if (config === null && nativeBoot() === null) instanceConfig().then(setLoaded, () => {});
    const back = googleReturn("signin", "error");
    if (back === null) return;
    if (back.kind === "error") setError(googleErrorText(back.value));
    // Reloaded rather than told: the credential is kept, and each bundle's store starts from it.
    else attempt(() => googleSignIn(back.value).then(() => window.location.reload()));
  }, []);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy || !signInReady(name, password)) return;
    attempt(() => signInAuth().login(name.trim(), password));
  };

  const answer = (given: SecondAnswer | null): void => {
    if (asked === null) return;
    setAsked(given === null ? null : { ...asked, sending: true });
    asked.answer(given);
  };

  const here = typeof window !== "undefined" && window.location?.hash?.startsWith("#/") === true ? window.location.hash : "#/";

  // No confirmation: this computer keeps the account's device and daemon root, so signing in again restores it.
  const leave = (): void => {
    setError(null);
    void signInAuth()
      .switchBack()
      .catch((cause: unknown) => setError(errorText(cause)));
  };
  const remove = (): void => {
    setError(null);
    void signInAuth()
      .forgetAccount()
      .catch((cause: unknown) => setError(errorText(cause)));
  };

  const field = `mt-1 w-full ${FIELD}`;

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm">
        {/* Only on a window nobody has signed in to: a signed-out account may not repoint its server (Q5.120). */}
        {exits.server && (
          <button
            type="button"
            onClick={() => signInAuth().pickServer()}
            // Disabled mid-request: App.tsx checks pickingServer before phase, so a login landing behind it would strand the server form.
            disabled={busy}
            className="tap -ml-1 mb-3 flex items-center gap-0.5 text-sm text-muted hover:text-fg disabled:text-faint"
          >
            <Icon as={ChevronLeft} size={14} />
            Server
          </button>
        )}
        {exits.back && back != null && (
          <button
            type="button"
            onClick={leave}
            disabled={busy}
            className="tap -ml-1 mb-3 flex max-w-full items-center gap-0.5 text-sm text-muted hover:text-fg disabled:text-faint"
          >
            <Icon as={ChevronLeft} size={14} />
            <span className="truncate">{back.label}</span>
          </button>
        )}

        <h1 className="text-xl font-semibold">Reemoat</h1>
        <p className="mt-1 text-sm text-muted">Sign in to reach your machines.</p>

        {/* Only the involuntary notice (expired or revoked session); a refused submit supersedes it. */}
        {notice !== null && error === null && (
          <p className="mt-3 text-sm font-medium text-fg">{notice}</p>
        )}

        {asked !== null && <SecondStepForm key={asked.step.challenge} asked={asked} busy={asked.sending} answer={answer} />}

        <form onSubmit={submit} hidden={asked !== null}>
          {/* autoComplete stays username for either identifier kind; email would stop a manager offering a saved username. */}
          <label
            htmlFor="signin-name"
            className={`mt-4 block ${FIELD_LABEL}`}
          >
            Username or email
          </label>
          <input
            id="signin-name"
            name="username"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="username"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            className={field}
          />

          <label
            htmlFor="signin-password"
            className={`mt-3 block ${FIELD_LABEL}`}
          >
            Password
          </label>
          <input
            id="signin-password"
            name="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            enterKeyHint="go"
            className={field}
          />

          {error !== null && <p className="mt-2 text-sm text-danger">{error}</p>}

          <div className="mt-4 flex gap-2">
            <Button type="submit" tone="primary" disabled={busy || !signInReady(name, password)} className="flex-1">
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </div>
        </form>

        {asked === null && (ways?.google === true || (ways?.passkeys === true && passkeysSupported())) && (
          <div className="mt-2 flex flex-col gap-2">
            {ways?.passkeys === true && passkeysSupported() && (
              <Button disabled={busy} onClick={() => attempt(() => passkeySignIn().then(() => window.location.reload()))}>
                Use a passkey
              </Button>
            )}
            {/* A link: the server answers with the way to Google, and only a plain navigation follows it. */}
            {ways?.google === true && (
              <a
                href={`/v1/google/start?to=${encodeURIComponent(here)}`}
                aria-disabled={busy}
                className={`tap press flex min-h-11 items-center justify-center rounded-md border border-edge-strong px-3 text-sm ${busy ? "pointer-events-none text-faint" : ""}`}
              >
                Continue with Google
              </a>
            )}
          </div>
        )}

        {/* Absolute and in a new target: a relative href is a no-op under the shell, and a same-origin navigation would discard what was typed. */}
        <div className="mt-4 min-h-5 text-sm">
          {showsGateLink("forgot", config) && (
            <a href={`${authority}/forgot`} target="_blank" rel="noreferrer" className={`tap ${LINK}`}>
              Forgot password?
            </a>
          )}
        </div>

        <div className="mt-8 space-y-2 text-sm text-muted">
          {nativeBoot()?.durable === false && (
            <p className="text-fg">
              This computer has no credential store Reemoat can use, so it will ask you to sign in again after it
              restarts.
            </p>
          )}
          {showsGateLink("register", config) && (
            <p>
              No account?{" "}
              <a href={`${authority}/register`} target="_blank" rel="noreferrer" className={`tap ${LINK}`}>
                Create one
              </a>
            </p>
          )}
          {gateNotice(config) !== null && <p>{gateNotice(config)}</p>}
          {exits.remove && (
            <p>
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                className="tap text-muted hover:text-fg disabled:text-faint"
              >
                Remove account
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function SecondStepForm({ asked, busy, answer }: { asked: Asked; busy: boolean; answer: (given: SecondAnswer | null) => void }): ReactNode {
  const { methods, challenge } = asked.step;
  const [method, setMethod] = useState<"totp" | "recovery">(methods.includes("totp") ? "totp" : "recovery");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const passkey = methods.includes("passkey") && passkeysSupported();
  const typed = methods.includes("totp") || methods.includes("recovery");
  const shown = error ?? (asked.failed === null ? null : errorText(asked.failed));

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy || code.trim() === "") return;
    setError(null);
    answer({ method, code: code.trim() });
  };
  const usePasskey = (): void => {
    setError(null);
    secondStepPasskey(challenge).then(answer, (cause: unknown) => {
      if (!passkeyCancelled(cause)) setError(errorText(cause));
    });
  };

  return (
    <div className="mt-4">
      <h2 className="text-base font-semibold">One more step</h2>
      {typed && (
        <form onSubmit={submit}>
          <label htmlFor="signin-code" className={`mt-3 block ${FIELD_LABEL}`}>
            {method === "totp" ? "Code from your authenticator app" : "Recovery code"}
          </label>
          <input
            id="signin-code"
            name="code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoComplete="one-time-code"
            inputMode={method === "totp" ? "numeric" : "text"}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            className={`mt-1 w-full ${FIELD}`}
          />
          <div className="mt-4 flex gap-2">
            <Button type="submit" tone="primary" disabled={busy || code.trim() === ""} className="flex-1">
              {busy ? "Checking…" : "Verify"}
            </Button>
          </div>
        </form>
      )}
      {shown !== null && <p className="mt-2 text-sm text-danger">{shown}</p>}
      {passkey && (
        <div className="mt-2 flex flex-col">
          <Button disabled={busy} onClick={usePasskey}>
            Use a passkey
          </Button>
        </div>
      )}
      <div className="mt-4 flex flex-col items-start gap-2 text-sm">
        {methods.includes("totp") && methods.includes("recovery") && (
          <button
            type="button"
            disabled={busy}
            className="tap text-muted hover:text-fg disabled:text-faint"
            onClick={() => {
              setCode("");
              setMethod(method === "totp" ? "recovery" : "totp");
            }}
          >
            {method === "totp" ? "Use a recovery code" : "Use the authenticator app"}
          </button>
        )}
        <button type="button" disabled={busy} className="tap text-muted hover:text-fg disabled:text-faint" onClick={() => answer(null)}>
          Start again
        </button>
      </div>
    </div>
  );
}
