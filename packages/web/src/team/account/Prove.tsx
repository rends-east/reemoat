import { useState, type ReactNode } from "react";
import { changePasswordError } from "../../account.js";
import type { Proof, Security } from "../../cp.js";
import { googleProof, spendGoogleProof } from "../../googleReturn.js";
import { errorText } from "../../http.js";
import { Button, LINK, type DangerIcon } from "../../ui/bits";
import { FormGroup, Inline, Stack, Text } from "@reemoat/ui";
import { passkeyCancelled, passkeysSupported } from "../../webauthn.js";
import { useApp } from "../context.js";
import { Ask, Pending, TextRow, useAccountApi, useLoad } from "./bits.js";

export const Away = ({ url }: { url: string }): ReactNode => (
  <Text>
    <a href={url} rel="noreferrer" className={`tap ${LINK}`}>
      Continue at Google
    </a>
  </Text>
);

export function proofMode(security: Security): "factor" | "password" | "google" | "none" {
  if (security.twoFactor.on) return "factor";
  if (security.hasPassword) return "password";
  return security.google.linked !== null ? "google" : "none";
}

export interface ProofState {
  given: boolean;
  password: boolean;
  make(): Proof | undefined;
  row: ReactNode;
  more: ReactNode;
}

export function useProof({
  known,
  ready,
  act,
  words = changePasswordError,
  refused = null,
}: {
  known?: Security | null;
  ready: boolean;
  act: (proof: Proof) => Promise<unknown>;
  words?: (cause: unknown) => string;
  refused?: string | null;
}): ProofState {
  const api = useAccountApi();
  const { extras } = useApp();
  const held = useLoad(() => (known ? Promise.resolve(known) : api.security()));
  const security = held.data;
  const mode = security === null ? null : proofMode(security);
  const totp = security?.twoFactor.totp === true;
  const methods = security?.twoFactor.methods ?? [];
  const [recovery, setRecovery] = useState(false);
  const code = recovery || !totp ? "recovery" : "totp";
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [away, setAway] = useState<string | null>(null);
  const confirmed = mode === "google" ? googleProof() : null;
  const given = mode === "none" ? true : mode === "google" ? confirmed !== null : mode !== null && typed.trim() !== "";
  const make = (): Proof | undefined => {
    if (mode === "password") return { kind: "password", password: typed };
    if (mode === "factor") return { kind: code, code: typed.trim() };
    if (mode !== "google") return undefined;
    spendGoogleProof();
    return { kind: "google", code: confirmed ?? "" };
  };
  const withPasskey = (): void => {
    setError(null);
    void api.proofPasskey().then(act).catch((cause: unknown) => {
      if (!passkeyCancelled(cause)) setError(words(cause));
    });
  };
  const withGoogle = (): void => {
    setError(null);
    void api.googleStart("proof", undefined, window.location.hash).then(({ url }) => setAway(url === "" ? null : url), (cause: unknown) => setError(errorText(cause)));
  };

  const row =
    mode === "password" ? (
      <TextRow label="Your password" type="password" autoComplete="current-password" value={typed} onChange={setTyped} error={refused} />
    ) : mode === "factor" ? (
      <TextRow label={code === "totp" ? "6-digit code" : "Recovery code"} autoComplete="one-time-code" value={typed} onChange={setTyped} error={refused} />
    ) : null;
  const passkey = mode === "factor" && methods.includes("passkey") && (passkeysSupported() || extras !== null);
  const more = (
    <>
      {security === null && <Pending of={held} />}
      {mode === "factor" && (passkey || totp) && (
        <Inline gap="xs" wrap>
          {passkey && <Button size="sm" disabled={!ready} onClick={withPasskey}>Confirm with a passkey</Button>}
          {totp && (
            <Button size="sm" onClick={() => {
              setTyped("");
              setRecovery(!recovery);
            }}>
              {recovery ? "Use the authenticator app" : "Use a recovery code"}
            </Button>
          )}
        </Inline>
      )}
      {mode === "google" &&
        (confirmed !== null ? (
          <Text tone="muted" as="p">Confirmed with Google.</Text>
        ) : (
          <div>{away === null ? <Button size="sm" onClick={withGoogle}>Confirm with Google</Button> : <Away url={away} />}</div>
        ))}
      {error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
    </>
  );
  return { given, password: mode === "password", make, row, more };
}

export function Prove({
  title,
  label,
  security,
  username,
  danger,
  ready = true,
  words = changePasswordError,
  run,
  onClose,
  children,
}: {
  title: string;
  label: string;
  security?: Security | null;
  username: string;
  danger?: DangerIcon;
  ready?: boolean;
  words?: (cause: unknown) => string;
  run: (proof: Proof | undefined) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}): ReactNode {
  const proof = useProof({ ...(security !== undefined && { known: security }), ready, act: run, words });
  return (
    <Ask title={title} label={label} {...(proof.password && { username })} words={words} ready={ready && proof.given} {...(danger && { danger })} onClose={onClose} run={() => run(proof.make())}>
      <Stack gap="s">
        {children}
        {proof.row !== null && <FormGroup>{proof.row}</FormGroup>}
        {proof.more}
      </Stack>
    </Ask>
  );
}
