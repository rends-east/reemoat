import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Spinner } from "../../ui/bits";
import { useApp } from "../context";
import { go, href } from "../route";
import { closeOauthReturn, forgetSignIn, keptSignIn, type KeptSignIn, type OauthArrival } from "./oauth";
import { appRefusal } from "./words";

interface Outcome {
  ok: boolean;
  words: string;
}

// Finished once however often the page is drawn: the code is spent by the first.
const sent = new WeakMap<OauthArrival, Promise<unknown>>();

/** Where an app's sign-in comes back to, before any workspace's page. */
export function OauthPage({ arrival }: { arrival: OauthArrival }): ReactNode {
  const { store, state } = useApp();
  const [kept] = useState<KeptSignIn | null>(() => keptSignIn(window.sessionStorage));
  const [outcome, setOutcome] = useState<Outcome | null>(() => {
    if (arrival.kind === "error") return { ok: false, words: `The sign-in was not completed (${arrival.error}). Nothing was connected.` };
    if (arrival.kind === "bare" || kept === null) {
      return { ok: false, words: "This sign-in was begun in another browser, or the page has forgotten it. Nothing was connected." };
    }
    return null;
  });

  useEffect(() => {
    if (arrival.kind !== "code" || kept === null) return;
    let gone = false;
    let finishing = sent.get(arrival);
    if (finishing === undefined) sent.set(arrival, (finishing = store.client.apps.finish(kept.workspace, kept.signinId, { state: arrival.state, code: arrival.code })));
    finishing.then(
      () => {
        forgetSignIn(window.sessionStorage);
        if (!gone) setOutcome({ ok: true, words: "The account is connected." });
      },
      (cause: unknown) => {
        if (ApiError.isApiError(cause) && cause.status === 401) {
          // Never read past the sign-in wall, so it is sent again after it.
          sent.delete(arrival);
          store.signedOut();
        } else if (!gone) setOutcome({ ok: false, words: appRefusal(cause, state.workspace?.role === "owner" || state.workspace?.role === "admin") });
      },
    );
    return () => {
      gone = true;
    };
  }, [arrival]);

  const leave = (to: string): void => {
    forgetSignIn(window.sessionStorage);
    closeOauthReturn();
    go(to);
  };
  const back = kept?.where || href.board;

  return (
    <div className="flex h-dvh flex-col items-center justify-center bg-ink p-4">
      <div className="w-full max-w-sm rounded-xl border border-edge bg-surface p-6 shadow-lg">
        <h1 className="mb-2 text-lg font-semibold">{outcome === null ? "Connecting" : outcome.ok ? "Connected" : "Not connected"}</h1>
        {outcome === null ? (
          <Spinner />
        ) : (
          <>
            <p role="status" className="mb-4 text-sm">{outcome.words}</p>
            <div className="flex flex-wrap gap-2">
              {outcome.ok || kept !== null ? (
                <Button tone="primary" onClick={() => leave(back)}>{outcome.ok ? "Continue" : "Go back"}</Button>
              ) : (
                <Button tone="primary" onClick={() => leave(href.page("team", "tools"))}>Begin again</Button>
              )}
              {!outcome.ok && kept !== null && <Button onClick={() => leave(href.page("team", "tools"))}>Begin again</Button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
