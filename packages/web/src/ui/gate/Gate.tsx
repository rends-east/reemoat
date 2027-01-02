import { Button, LineField } from "@reemoat/ui";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { linkError, passwordProblem, passwordProblemText, registerError, signInReady } from "../../account";
import * as cp from "../../cp";
import { ApiError } from "../../http";
import {
  gateNeedsSession,
  gateNeedsToken,
  gateOutranksSession,
  gateUsable,
  incompleteLinkRemedy,
  readGateToken,
  readPastedGateToken,
  signupScreen,
  type GateScreen,
} from "../../gate";
import { LEGAL_DOCS, legalPath, legalTitle, legalPublishable } from "../../legal";
import { navigate } from "../../history";
import { store, type GateState } from "../../gateStore";
import { LINK, Spinner } from "../bits";
import { CHECKBOX } from "../kit/Field";
import { SignIn } from "../SignIn";
import { Done } from "./Done";
import { Aside, Gap, GateCard, HOME_LABEL, openReemoat, ToHome, WORD } from "./GateCard";

function PasteLink({ onToken }: { onToken: (token: string) => void }): ReactNode {
  const [value, setValue] = useState("");
  const [rejected, setRejected] = useState(false);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const token = readPastedGateToken(value);
    if (token === null) {
      setRejected(true);
      return;
    }
    onToken(token);
  };

  return (
    <form onSubmit={submit}>
      <LineField
        id="gate-paste"
        label="Link or code"
        autoComplete="off"
        verbatim
        value={value}
        onChange={(next) => {
          setValue(next);
          setRejected(false);
        }}
      />
      <Gap error={rejected ? "That does not look like one of our links. Copy the whole link from the email." : null} />
      <Button wide kind="primary" type="submit" disabled={value.trim().length === 0}>
        Continue
      </Button>
    </form>
  );
}

export function Gate({ screen, state }: { screen: GateScreen; state: GateState }): ReactNode {
  const [fromUrl] = useState(() => readGateToken(window.location.hash));
  const [pasted, setPasted] = useState<string | null>(null);
  const token = fromUrl ?? pasted;

  if (gateNeedsToken(screen) && !gateUsable(screen, token)) {
    const remedy = incompleteLinkRemedy(screen);
    return (
      <GateCard
        title="This link is incomplete"
        lead="Some mail apps cut the end off a link. Paste the whole one from your email, or ask for a new one."
        footer={
          <>
            {remedy !== null && (
              <button type="button" className={WORD} onClick={() => navigate(remedy.path, true)}>
                {remedy.label}
              </button>
            )}
            <ToHome />
          </>
        }
      >
        <PasteLink onToken={setPasted} />
      </GateCard>
    );
  }

  if (gateNeedsSession(screen) && state.phase === "signed_out") {
    const why = "This link needs you signed in. Sign in here and it finishes by itself — nothing has been spent.";
    return (
      <SignIn
        notice={state.authError === null ? why : `${state.authError} ${why}`}
        config={state.config}
      />
    );
  }

  if (!gateOutranksSession(screen) && state.phase === "ready" && state.me !== null) {
    return (
      <GateCard
        title={`You are signed in as ${state.me.name}.`}
        footer={
          <button type="button" className={WORD} onClick={() => void store.signOut()}>
            Sign out and use another account
          </button>
        }
      >
        <Button wide kind="primary" onClick={openReemoat}>
          {HOME_LABEL}
        </Button>
      </GateCard>
    );
  }

  switch (screen) {
    case "register":
      return <Register state={state} />;
    case "forgot":
      return <Forgot />;
    case "reset":
      return <ResetPassword token={token ?? ""} />;
    case "confirm":
      return <Confirm token={token ?? ""} />;
    case "verify":
      return <VerifyEmail token={token ?? ""} />;
  }
}

function Register({ state }: { state: GateState }): ReactNode {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [settled, setSettled] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const screen = signupScreen(state.config, settled);

  useEffect(() => {
    if (screen !== "waiting") return;
    let live = true;
    void store.refreshConfig().then(() => {
      if (live) setSettled(true);
    });
    return () => {
      live = false;
    };
  }, [screen, attempt]);

  if (screen === "waiting") {
    return (
      <GateCard title="Create an account" footer={<ToHome />}>
        <div className="flex">
          <Spinner />
        </div>
      </GateCard>
    );
  }

  if (screen === "unavailable") {
    return (
      <GateCard
        title="Cannot tell whether sign-up is open"
        lead="This server did not say what it allows, so this form cannot know what to ask for. It may be down, or it may be older than this screen."
        footer={<ToHome />}
      >
        <Button
          wide
          kind="primary"
          onClick={() => {
            setSettled(false);
            setAttempt((previous) => previous + 1);
          }}
        >
          Try again
        </Button>
      </GateCard>
    );
  }

  if (screen === "closed") {
    return (
      <GateCard
        title="Registration is closed"
        lead="Ask whoever runs this server for an account."
        footer={<ToHome />}
      >
        <></>
      </GateCard>
    );
  }

  if (sentTo !== null) {
    return (
      <GateCard
        title="Check your mail"
        lead={`We sent a confirmation link to ${sentTo}. Open it to finish signing up.`}
        footer={<ToHome />}
      >
        <Aside>The link is good for 24 hours. If it does not arrive, check your spam folder.</Aside>
      </GateCard>
    );
  }

  const wantsEmail = screen === "open_verified";
  const wantsConsent = state.config?.legal === true && legalPublishable();
  const problem = password.length > 0 || confirm.length > 0 ? passwordProblem("", password, confirm) : null;
  const ready =
    !busy &&
    signInReady(name, password) &&
    confirm.length > 0 &&
    problem === null &&
    (!wantsEmail || email.trim().length > 0) &&
    (!wantsConsent || accepted);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    void cp
      .register({
        name: name.trim(),
        password,
        ...(wantsEmail ? { email: email.trim() } : {}),
        ...(wantsConsent ? { acceptedTerms: true } : {}),
      })
      .then(async (answer) => {
        if (answer.kind === "sent") {
          setSentTo(email.trim());
          return;
        }
        await store.adoptSession(answer.session);
        openReemoat();
      })
      .catch((cause: unknown) => setError(registerError(cause)))
      .finally(() => setBusy(false));
  };

  if (state.config?.legal === true && !legalPublishable()) {
    return (
      <GateCard title="Sign-up is unavailable" footer={<ToHome />}>
        <p className="text-sm text-muted">
          This instance requires agreement to its legal documents, but it does not publish them
          yet — so there is nothing to agree to and no account can be created.
        </p>
        <p className="pt-2 text-sm text-muted">
          If you run this instance: fill in every field of <code>OPERATOR</code> in{" "}
          <code>packages/web/src/legal/operator.ts</code>, or turn{" "}
          <code>REEMOAT_CP_LEGAL_DOCUMENTS</code> off.
        </p>
      </GateCard>
    );
  }

  return (
    <GateCard title="Create an account" footer={<ToHome />}>
      <form onSubmit={submit}>
        <LineField id="reg-name" name="username" label="Username (required)" value={name} onChange={setName} autoComplete="username" verbatim />
        <Aside>
          Letters, digits and . _ - only, and not an email address. You can sign in with this or,
          once it is confirmed, with your email address.
        </Aside>

        {!wantsEmail && (
          <Aside>
            This server cannot send mail, so it does not ask for an address — and there is no
            password recovery on it.
          </Aside>
        )}

        {wantsEmail && (
          <>
            <LineField id="reg-email" name="email" type="email" label="Email (required)" value={email} onChange={setEmail} autoComplete="email" verbatim />
            <Aside>We send a confirmation link here. It is also how you reset a lost password.</Aside>
          </>
        )}

        <LineField id="reg-password" name="new-password" type="password" label="Password (required)" value={password} onChange={setPassword} autoComplete="new-password" />
        <LineField id="reg-confirm" type="password" label="Confirm password (required)" value={confirm} onChange={setConfirm} autoComplete="new-password" enterKeyHint="go" />

        <Gap error={error} note={problem === null ? null : passwordProblemText(problem)}>
          {wantsConsent ? (
            <label className="flex min-h-11 items-start gap-2 pt-3 pr-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
                className={`mt-0.5 ${CHECKBOX}`}
              />
              <span>
                I agree to
                {LEGAL_DOCS.map((doc, position) => (
                  <span key={doc}>
                    {position === 0 ? " " : position === LEGAL_DOCS.length - 1 ? " and " : ", "}
                    the{" "}
                    <a href={legalPath(doc)} target="_blank" rel="noreferrer" className={LINK}>
                      {legalTitle(doc)}
                    </a>
                  </span>
                ))}
                .
              </span>
            </label>
          ) : undefined}
        </Gap>
        <Button wide kind="finish" type="submit" disabled={!ready}>
          {busy ? "Signing up…" : "Create account"}
        </Button>
      </form>
    </GateCard>
  );
}

function Forgot(): ReactNode {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) {
    return (
      <GateCard
        title="Check your mail"
        lead="If that address has an account here, a reset link is on its way. It works once and expires in an hour."
        footer={<ToHome />}
      >
        <Aside>If it does not arrive, check your spam folder.</Aside>
      </GateCard>
    );
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (busy || email.trim().length === 0) return;
    setBusy(true);
    setError(null);
    void cp
      .requestPasswordReset(email.trim())
      .then(() => setSent(true))
      .catch((cause: unknown) => setError(linkError(cause)))
      .finally(() => setBusy(false));
  };

  return (
    <GateCard
      title="Reset your password"
      lead="We send a link to the address on your account."
      footer={<ToHome />}
    >
      <form onSubmit={submit}>
        <LineField id="forgot-email" name="email" type="email" label="Email" value={email} onChange={setEmail} autoComplete="email" verbatim enterKeyHint="go" />
        <Gap error={error} />
        <Button wide kind="finish" type="submit" disabled={busy || email.trim().length === 0}>
          {busy ? "Sending…" : "Send reset link"}
        </Button>
      </form>
    </GateCard>
  );
}

function ResetPassword({ token }: { token: string }): ReactNode {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keysLeft, setKeysLeft] = useState<number | null>(null);

  const problem = password.length > 0 || confirm.length > 0 ? passwordProblem("", password, confirm) : null;
  const ready = !busy && password.length > 0 && confirm.length > 0 && problem === null;

  if (keysLeft !== null) {
    return (
      <Done title="Password set" lead="You are signed in, and every other device was signed out.">
        {keysLeft > 0 && (
          <p className="pb-6 text-sm text-muted">
            This account still has {keysLeft} API key{keysLeft === 1 ? "" : "s"}. They were left alone — retire them
            under Settings → API keys if you think somebody else has one.
          </p>
        )}
      </Done>
    );
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    void cp
      .consumePasswordReset(token, password)
      .then(async (answer) => {
        await store.adoptSession(answer);
        setKeysLeft(answer.apiKeysActive);
      })
      .catch((cause: unknown) => setError(linkError(cause)))
      .finally(() => setBusy(false));
  };

  return (
    <GateCard
      title="Choose a password"
      lead="Setting it signs you in and signs out every other device."
      footer={<ToHome />}
    >
      <form onSubmit={submit}>
        <input type="text" name="username" autoComplete="username" className="sr-only" tabIndex={-1} readOnly value="" />
        <LineField id="reset-password" type="password" label="New password" value={password} onChange={setPassword} autoComplete="new-password" />
        <LineField id="reset-confirm" type="password" label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" enterKeyHint="go" />
        <Gap error={error} note={problem === null ? null : passwordProblemText(problem)} />
        <Button wide kind="finish" type="submit" disabled={!ready}>
          {busy ? "Saving…" : "Set password"}
        </Button>
      </form>
    </GateCard>
  );
}

function Confirm({ token }: { token: string }): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [claim] = useState(() => cp.keptClaim());
  const [asks, setAsks] = useState(claim === null);
  const [password, setPassword] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);

  const finish = (): void => {
    if (busy || (asks && password === "")) return;
    setBusy(true);
    setError(null);
    setWrong(null);
    void cp
      .confirmRegistration(token, asks ? { password } : claim === null ? {} : { claim })
      .then((answer) => setConfirmed(answer.user.name))
      .catch((cause: unknown) => {
        if (!ApiError.isApiError(cause) || (cause.code !== "password_required" && cause.code !== "wrong_password")) return setError(linkError(cause));
        if (asks) setWrong("That is not the password chosen at sign-up.");
        else setAsks(true);
      })
      .finally(() => setBusy(false));
  };

  if (confirmed !== null) {
    return (
      <Done
        title="Account confirmed"
        lead={`The account ${confirmed} is ready. You sign in with the password you chose when you signed up.`}
      />
    );
  }

  return (
    <GateCard
      title="Confirm your account"
      lead="This finishes your sign-up. You then sign in with the password you chose."
      footer={<ToHome />}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          finish();
        }}
      >
        {asks && <LineField type="password" label="The password you chose" autoComplete="current-password" value={password} onChange={setPassword} autoFocus />}
        <Gap error={wrong ?? error} bare={!asks} />
        <Button wide kind="finish" type="submit" disabled={busy || (asks && password === "")}>
          {busy ? "Confirming…" : "Confirm account"}
        </Button>
      </form>
    </GateCard>
  );
}

function VerifyEmail({ token }: { token: string }): ReactNode {
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState("");

  useEffect(() => {
    let live = true;
    void cp
      .verifyMyEmail(token)
      .then((answer) => {
        if (!live) return;
        setAddress(answer.email);
        setState("done");
        void store.refreshMe();
      })
      .catch((cause: unknown) => {
        if (!live) return;
        setError(linkError(cause));
        setState("failed");
      });
    return () => {
      live = false;
    };
  }, [token]);

  if (state === "working") {
    return (
      <GateCard title="Confirming your address" footer={<ToHome />}>
        <div className="flex">
          <Spinner />
        </div>
      </GateCard>
    );
  }

  if (state === "failed") {
    return (
      <GateCard title="That link did not work" footer={<ToHome />}>
        <Aside tone="danger">{error}</Aside>
        <Aside>If you are signed in on another device, ask for a new link under Settings → Account.</Aside>
      </GateCard>
    );
  }

  return <Done title="Address confirmed" lead={`${address} can now reset this account's password.`} />;
}
