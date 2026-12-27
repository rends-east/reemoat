import { Button as KitButton } from "@reemoat/ui";
import { useState, type FormEvent, type ReactNode } from "react";
import { changePasswordError, passwordProblem, passwordProblemText } from "../account";
import { Button, FIELD } from "../ui/bits";
import { GateCard } from "../ui/gate/GateCard";
import { FIELD_LABEL } from "../ui/kit/Field";
import { useTeam, type TeamStore } from "./store";

const FIELDS = [
  { key: "current", label: "The password you were given", autoComplete: "current-password" },
  { key: "next", label: "New password", autoComplete: "new-password" },
  { key: "confirm", label: "Again", autoComplete: "new-password" },
] as const;

/** Not dismissible: the identity server refuses the account until this is done. The address stays, so what was open comes back. */
export function PasswordWall({ store }: { store: TeamStore }): ReactNode {
  const { me } = useTeam(store);
  const [typed, setTyped] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { current, next, confirm } = typed;
  const problem = next !== "" || confirm !== "" ? passwordProblem(current, next, confirm) : null;
  const ready = !busy && current !== "" && next !== "" && confirm !== "" && problem === null;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    void store.client
      .changePassword(current, next)
      .then(() => store.start())
      .catch((cause: unknown) => {
        setError(changePasswordError(cause));
        setBusy(false);
      });
  };

  return (
    <div className="h-dvh overflow-y-auto bg-page">
      <GateCard
        title="Choose your own password"
        lead="This account was created for you with a temporary password. It has to be replaced before you can go any further."
        footer={<Button size="sm" tone="ghost" onClick={() => void store.signOut()}>Sign out</Button>}
      >
        <form onSubmit={submit}>
          {/* A password manager updating a saved entry has to know which one. */}
          <input type="text" name="username" autoComplete="username" className="sr-only" tabIndex={-1} readOnly value={me?.name ?? ""} />
          {FIELDS.map((field, at) => (
            <label key={field.key} className={`mt-3 block ${FIELD_LABEL}`}>
              {field.label}
              <input
                type="password"
                autoFocus={at === 0}
                autoComplete={field.autoComplete}
                value={typed[field.key]}
                onChange={(event) => setTyped({ ...typed, [field.key]: event.target.value })}
                className={`mt-1 w-full ${FIELD}`}
              />
            </label>
          ))}
          {problem !== null && <p className="mt-2 text-sm text-muted">{passwordProblemText(problem)}</p>}
          {error !== null && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          <div className="mt-4">
            <KitButton wide kind="finish" type="submit" disabled={!ready} busy={busy}>Set my password</KitButton>
          </div>
        </form>
      </GateCard>
    </div>
  );
}
