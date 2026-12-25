import { useState, type ReactNode } from "react";
import { askingCode, askingWhat, type Asking } from "../approvals";
import { codeOf } from "../deviceAccess";
import { errorText } from "../http";
import { nativeBoot } from "../native";
import { platformName } from "../platform";
import { navigate } from "../router";
import { settingsLeafPath } from "../settings";
import { store, type AppState } from "../store";
import { Button } from "./bits";
import { APPROVAL_CODE } from "./settings/approveOnly";
import { toast } from "./Toast";

/** This device's own code while a machine will not let it in; null where nothing waits on it. */
export function waitingCode(state: AppState): string | null {
  return state.machines.some((machine) => machine.offlineReason === "device_pending") ? codeOf(nativeBoot()?.devicePublicKey ?? null) : null;
}

/** Over the list and at the head of Settings → Devices: who waits for this account to say they are its own, and this device's own wait (Q1.668). */
export function ApprovalNotice({ state, className = "" }: { state: AppState; className?: string }): ReactNode {
  const code = waitingCode(state);
  if (code === null && state.asking.length === 0) return null;
  return (
    <div className={`flex max-h-[50dvh] shrink-0 flex-col gap-2 overflow-y-auto ${className}`}>
      {code !== null && (
        <section className="rounded-lg border border-edge bg-surface p-3" role="status">
          <p className="text-sm font-medium">This device is waiting to be let in</p>
          <p className={`mt-1 ${APPROVAL_CODE}`}>{code}</p>
          <p className="mt-1 text-xs text-muted">Let it in on a device you already use, if this code is shown there.</p>
        </section>
      )}
      {state.asking.map((ask) => (
        <AskingCard key={`${ask.ref} ${ask.publicKey}`} ask={ask} />
      ))}
    </div>
  );
}

function AskingCard({ ask }: { ask: Asking }): ReactNode {
  const [busy, setBusy] = useState(false);
  const code = askingCode(ask);
  const press = (act: () => Promise<void>): void => {
    setBusy(true);
    void act()
      .catch((cause: unknown) => toast("error", errorText(cause)))
      .finally(() => setBusy(false));
  };

  const refuse = (): void => {
    if (ask.kind === "machine") return store.askLater(ask);
    press(async () => {
      await store.turnAway(ask);
      if (ask.kind === "key") return toast("ok", "That API key is revoked.");
      // It got as far as this with the account's password, and signing it out leaves that in somebody's hands.
      toast("ok", `${ask.name} is signed out. It had your password, so change it.`);
      navigate(settingsLeafPath("password"));
    });
  };

  return (
    <section className="rounded-lg border border-edge bg-surface p-3">
      <p className="text-sm">
        <span className="font-medium">
          <bdi>{ask.name}</bdi>
        </span>{" "}
        {askingWhat(ask.kind)}
      </p>
      {/* On a line holding nothing the asker chose (Q1.656). */}
      {code !== null && <p className={`mt-1 ${APPROVAL_CODE}`}>{code}</p>}
      <p className="mt-1 text-xs text-muted">
        {ask.platform !== null && ask.platform.length > 0 ? `${platformName(ask.platform)} · ` : ""}
        {askingProof(ask.kind)}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <Button size="sm" disabled={busy} onClick={refuse}>
          {ask.kind === "machine" ? "Not now" : ask.kind === "key" ? "Revoke" : "Not me"}
        </Button>
        <Button size="sm" tone="primary" disabled={busy || code === null} ariaLabel={`Let ${ask.name} in`} onClick={() => press(() => store.letIn(ask).then(() => toast("ok", `${ask.name} is let in.`)))}>
          Let in
        </Button>
      </div>
    </section>
  );
}

/** Where the other half of the comparison is found. */
function askingProof(kind: Asking["kind"]): string {
  switch (kind) {
    case "device":
      return "Only if it shows this code.";
    case "key":
      return "Only if your script printed this code.";
    case "machine":
      return "Only if you added it. Its daemon prints this fingerprint.";
    default: {
      const unreached: never = kind;
      return unreached;
    }
  }
}
