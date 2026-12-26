import { Building2, User } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Icon, Spinner } from "../../ui/bits";
import { SignIn } from "../../ui/SignIn";
import { useApp } from "../context";
import { at, go } from "../route";
import { GoOutside } from "./Marks";
import { ARRIVAL_WORDS, closeSetup, setupWords, workspaceOf, type SetupReturn } from "./setup";
import type { InstallationChoice, SetupAnswer } from "./types";

export function SetupPage({ returned }: { returned: SetupReturn }): ReactNode {
  const { store, state } = useApp();
  const signedOut = state.phase === "signedout";
  const [answer, setAnswer] = useState<SetupAnswer | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { arrival } = returned;

  const fail = (cause: unknown): void => {
    if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
    else setRefused(setupWords(cause));
  };

  useEffect(() => {
    if (signedOut) return;
    let live = true;
    returned.send(store.client.git.setupApp)?.then(
      (said) => live && setAnswer(said),
      (cause: unknown) => live && fail(cause),
    );
    return () => {
      live = false;
    };
  }, [returned, signedOut]);

  const bind = async (proof: string, one: InstallationChoice): Promise<void> => {
    setBusy(true);
    try {
      setAnswer(await store.client.git.bindApp(proof, one.installationId));
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  };

  const leave = (): void => {
    const from = arrival.kind === "send" ? workspaceOf(arrival.body.state) : null;
    const slug = (state.workspaces.find((one) => one.id === from) ?? state.workspace)?.slug;
    closeSetup();
    go(slug === undefined ? "#/work" : at("settings", slug));
  };

  return (
    <div className="h-dvh overflow-y-auto bg-ink">
      <main className="mx-auto w-full max-w-sm px-4 pt-10 pb-4">
        <div className="rounded-xl border border-edge bg-surface p-6 shadow-lg">
          <h1 className="mb-2 text-lg font-semibold">Connect GitHub</h1>
          {body()}
        </div>
      </main>
      {signedOut && (
        <div>
          <SignIn notice={null} config={null} />
        </div>
      )}
    </div>
  );

  function words(text: string, more?: ReactNode): ReactNode {
    return (
      <>
        <p role="status" className="text-sm wrap-anywhere">{text}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {more}
          {!signedOut && <Button size="sm" onClick={leave}>Open settings</Button>}
        </div>
      </>
    );
  }

  function body(): ReactNode {
    if (arrival.kind !== "send") return words(ARRIVAL_WORDS[arrival.kind]);
    if (signedOut) return <p className="text-sm">Sign in to finish connecting. Keep this page open: reloading it loses what GitHub sent.</p>;
    if (refused !== null) return words(refused);
    if (answer === null) return <Waiting>Checking with GitHub…</Waiting>;
    if ("connected" in answer) return words(`${answer.connected.account} is connected.`);
    if ("authorizeUrl" in answer) return words("One more step: GitHub has to say who you are.", <GoOutside url={answer.authorizeUrl}>Continue to GitHub</GoOutside>);
    if ("installUrl" in answer) return words("The App is not installed on any account you manage.", <GoOutside url={answer.installUrl}>Install it on GitHub</GoOutside>);
    return (
      <>
        <p className="text-sm">You manage several installations. Which one belongs to this workspace?</p>
        <ul className="mt-3 flex flex-col gap-2">
          {answer.choices.map((one) => (
            <li key={one.installationId}>
              <Button size="sm" className="w-full justify-start" disabled={busy} onClick={() => void bind(answer.proof, one)}>
                <Icon as={one.accountType === "Organization" ? Building2 : User} size={14} />
                <span className="min-w-0 truncate">{one.account}</span>
                <span className="text-xs text-muted">{one.accountType === "Organization" ? "Organisation" : "Personal"}</span>
              </Button>
            </li>
          ))}
        </ul>
        <Button size="sm" tone="ghost" className="mt-3" onClick={leave}>Cancel</Button>
      </>
    );
  }
}

function Waiting({ children }: { children: ReactNode }): ReactNode {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted">
      <Spinner />
      {children}
    </p>
  );
}
