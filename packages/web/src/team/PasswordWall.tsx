import { Button, LineField } from "@reemoat/ui";
import { useState, type FormEvent, type ReactNode } from "react";
import { changePasswordError, passwordProblem, passwordProblemText } from "../account";
import { Gap, GateCard, WORD } from "../ui/gate/GateCard";
import { useTeam, type TeamStore } from "./store";

const FIELDS = [
  { key: "current", label: "The password you were given", autoComplete: "current-password" },
  { key: "next", label: "New password", autoComplete: "new-password" },
  { key: "confirm", label: "Again", autoComplete: "new-password" },
] as const;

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
    <div className="h-dvh overflow-y-auto bg-ink">
      <GateCard
        title="Choose your own password"
        lead="This account was created for you with a temporary password. It has to be replaced before you can go any further."
        footer={<button type="button" className={WORD} onClick={() => void store.signOut()}>Sign out</button>}
      >
        <form onSubmit={submit}>
          <input type="text" name="username" autoComplete="username" className="sr-only" tabIndex={-1} readOnly value={me?.name ?? ""} />
          {FIELDS.map((field, at) => (
            <LineField
              key={field.key}
              type="password"
              label={field.label}
              autoFocus={at === 0}
              autoComplete={field.autoComplete}
              value={typed[field.key]}
              onChange={(value) => setTyped((held) => ({ ...held, [field.key]: value }))}
            />
          ))}
          <Gap error={error} note={problem === null ? null : passwordProblemText(problem)} />
          <Button wide kind="finish" type="submit" disabled={!ready} busy={busy}>Set my password</Button>
        </form>
      </GateCard>
    </div>
  );
}
