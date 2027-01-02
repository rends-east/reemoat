import { Button, LineField, Words } from "@reemoat/ui";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { signInError, signInReady } from "../account";
import { askSecondStep, googleSignIn, instanceConfig, passkeySignIn, SecondStepLeft, secondStepPasskey, type SecondAnswer, type SecondStep } from "../cp";
import { googleErrorText, googleReturn } from "../googleReturn";
import { gateNotice, showsGateLink } from "../gate";
import { errorText } from "../http";
import { signInAuth } from "../signInAuth";
import type { InstanceConfig } from "../instance";
import { passkeyCancelled, passkeysSupported } from "../webauthn";
import { LINK } from "./bits";
import { Aside, Gap, GateCard, HIT, WORD } from "./gate/GateCard";

interface Asked {
  step: SecondStep;
  failed: unknown;
  answer: (answer: SecondAnswer | null) => void;
  sending: boolean;
}

export function SignIn({
  notice,
  config,
}: {
  notice: string | null;
  config: InstanceConfig | null;
}): ReactNode {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [loaded, setLoaded] = useState<InstanceConfig | null>(null);
  const [settled, setSettled] = useState(config !== null);
  const ways = config ?? loaded;
  const [filled, setFilled] = useState({ name: false, password: false });
  const nameBox = useRef<HTMLInputElement>(null);
  const passwordBox = useRef<HTMLInputElement>(null);
  const ready = signInReady(name, password) || (filled.name && filled.password);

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
    if (config === null) instanceConfig().then(setLoaded, () => {}).finally(() => setSettled(true));
    const back = googleReturn("signin", "error");
    if (back === null) return;
    if (back.kind === "error") setError(googleErrorText(back.value));
    else attempt(() => googleSignIn(back.value).then(() => window.location.reload()));
  }, []);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const who = nameBox.current?.value ?? name;
    const secret = passwordBox.current?.value ?? password;
    if (busy || !signInReady(who, secret)) return;
    attempt(() => signInAuth().login(who.trim(), secret));
  };

  useEffect(() => {
    if (error !== null) passwordBox.current?.select();
  }, [error]);

  const answer = (given: SecondAnswer | null): void => {
    if (asked === null) return;
    setAsked(given === null ? null : { ...asked, sending: true });
    asked.answer(given);
  };

  const here = typeof window !== "undefined" && window.location?.hash?.startsWith("#/") === true ? window.location.hash : "#/";

  const passkeys = ways?.passkeys === true && passkeysSupported();

  return (
    <GateCard
      title="Reemoat"
      lead="Sign in to reach your machines."
      note={
        asked !== null ? (
          <h2 className="pt-2 text-sm font-semibold text-fg">One more step</h2>
        ) : notice !== null && error === null ? (
          <p className="pt-2 text-sm font-medium text-fg">{notice}</p>
        ) : undefined
      }
      footer={
        <>
          {settled && showsGateLink("forgot", ways) && (
            <a href="/forgot" target="_blank" rel="noreferrer" className={`tap ${HIT} ${LINK} text-muted!`}>
              Forgot password?
            </a>
          )}
          {asked === null && passkeys && (
            <button type="button" disabled={busy} className={WORD} onClick={() => attempt(() => passkeySignIn().then(() => window.location.reload()))}>
              Use a passkey
            </button>
          )}
          {asked === null && ways?.google === true && (
            <a href={`/v1/google/start?to=${encodeURIComponent(here)}`} aria-disabled={busy} className={`${WORD} ${busy ? "pointer-events-none" : ""}`}>
              Continue with Google
            </a>
          )}
          {settled && showsGateLink("register", ways) && (
            <p className="text-muted">
              No account?{" "}
              <a href="/register" target="_blank" rel="noreferrer" className={`tap ${HIT} ${LINK} text-muted!`}>
                Create one
              </a>
            </p>
          )}
          {settled && gateNotice(ways) !== null && <p className="text-muted">{gateNotice(ways)}</p>}
        </>
      }
    >
      {asked !== null && <SecondStepForm key={asked.step.challenge} asked={asked} busy={asked.sending} answer={answer} />}

      <form onSubmit={submit} hidden={asked !== null}>
        <LineField
          ref={nameBox}
          id="signin-name"
          name="username"
          label="Username or email"
          value={name}
          onChange={(next) => {
            setName(next);
            setFilled((held) => ({ ...held, name: false }));
          }}
          onFilled={() => setFilled((held) => ({ ...held, name: true }))}
          autoComplete="username"
          enterKeyHint="next"
          verbatim
        />
        <LineField
          ref={passwordBox}
          id="signin-password"
          name="password"
          type="password"
          label="Password"
          value={password}
          onChange={(next) => {
            setPassword(next);
            setFilled((held) => ({ ...held, password: false }));
          }}
          onFilled={() => setFilled((held) => ({ ...held, password: true }))}
          autoComplete="current-password"
          enterKeyHint="go"
        />
        <Gap error={error} />
        <Button wide kind="finish" type="submit" disabled={busy || !ready}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </GateCard>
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
    <div>
      {typed && (
        <form onSubmit={submit}>
          <LineField
            id="signin-code"
            name="code"
            label={method === "totp" ? "Code from your authenticator app" : "Recovery code"}
            value={code}
            onChange={setCode}
            autoComplete="one-time-code"
            inputMode={method === "totp" ? "numeric" : "text"}
            verbatim
            autoFocus
          />
          <Gap error={shown} />
          <Button wide kind="finish" type="submit" disabled={busy || code.trim() === ""}>
            {busy ? "Checking…" : "Verify"}
          </Button>
        </form>
      )}
      {!typed && shown !== null && <Aside tone="danger">{shown}</Aside>}
      <div className="pt-3">
        <Words>
          {passkey && (
            <button type="button" disabled={busy} className={WORD} onClick={usePasskey}>
              Use a passkey
            </button>
          )}
          {methods.includes("totp") && methods.includes("recovery") && (
            <button
              type="button"
              disabled={busy}
              className={WORD}
              onClick={() => {
                setCode("");
                setMethod(method === "totp" ? "recovery" : "totp");
              }}
            >
              {method === "totp" ? "Use a recovery code" : "Use the authenticator app"}
            </button>
          )}
          <button type="button" disabled={busy} className={WORD} onClick={() => answer(null)}>
            Start again
          </button>
        </Words>
      </div>
    </div>
  );
}
