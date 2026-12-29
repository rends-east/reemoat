import { Button as KitButton, FootActs } from "@reemoat/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { LINK, Spinner } from "../../ui/bits";
import { SignIn } from "../../ui/SignIn";
import { useApp } from "../context";
import { day, ROLE_NAME } from "../parts";
import { go, href, type Route } from "../route";
import type { OwnInvitation, PublicLink } from "../types";
import { refusalWords, stateWords } from "./refusals";

type Loaded = { kind: "invite"; invitation: OwnInvitation } | { kind: "join"; link: PublicLink } | { kind: "refused"; text: string; slug?: string };

const wordsOf = (kind: "invite" | "join", cause: unknown): string => (ApiError.isApiError(cause) ? (refusalWords(kind, cause.code) ?? errorText(cause)) : errorText(cause));

/** Accepting an invitation or a link. It is read before signing in where the server allows, and the address stays through it. */
export function JoinPage({ outside }: { outside: NonNullable<Route["outside"]> }): ReactNode {
  const { store, state } = useApp();
  const { kind, code } = outside;
  const signedOut = state.phase === "signedout";
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      if (kind === "join") return setLoaded({ kind, link: await store.client.showLink(code) });
      const invitation = await store.client.myInvitation(code);
      setLoaded({ kind, invitation });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setLoaded({ kind: "refused", text: wordsOf(kind, cause) });
    }
  }, [store, kind, code]);

  useEffect(() => {
    setLoaded(null);
    setError(null);
    // An invitation by address is shown only to its holder, so it waits for the sign-in.
    if (state.phase !== "loading" && !(kind === "invite" && signedOut)) void load();
  }, [load, kind, signedOut, state.phase === "loading"]);

  const leave = (): void => {
    const own = state.workspaces[0];
    go(own === undefined ? "#/work" : href.workspace(own.slug));
  };

  const accept = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const joined = kind === "join" ? await store.client.joinByLink(code) : await store.client.acceptInvitation(code);
      await store.enter(joined.workspace.slug);
    } catch (cause) {
      const slug = loaded?.kind === "join" ? loaded.link.workspace.slug : loaded?.kind === "invite" ? loaded.invitation.workspace.slug : undefined;
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (ApiError.isApiError(cause) && cause.code === "already_member") setLoaded({ kind: "refused", text: wordsOf(kind, cause), ...(slug !== undefined && { slug }) });
      else setError(wordsOf(kind, cause));
    } finally {
      setBusy(false);
    }
  };

  const decline = async (): Promise<void> => {
    setBusy(true);
    try {
      await store.client.declineInvitation(code);
      await store.loadInvitations();
      leave();
    } catch (cause) {
      setError(wordsOf(kind, cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-dvh overflow-y-auto bg-page">
      <div className="mx-auto w-full max-w-sm px-bar-4 pt-10 pb-4">
        <div className="rounded-xl bg-surface p-6 shadow-lg">{card()}</div>
      </div>
      {/* In a box of its own height, or the form takes a whole screen under the card. */}
      {signedOut && loaded?.kind !== "refused" && (
        <div>
          <SignIn notice={null} config={null} />
        </div>
      )}
    </div>
  );

  function card(): ReactNode {
    if (loaded === null) {
      if (kind === "invite" && signedOut) {
        return (
          <>
            <h1 className="text-lg font-semibold">You are invited to a workspace</h1>
            <p className="mt-2 text-sm text-muted">Sign in with the address the invitation was sent to and you will see it here.</p>
          </>
        );
      }
      return <Spinner />;
    }
    if (loaded.kind === "refused") {
      return (
        <>
          <h1 className="text-lg font-semibold">Cannot join</h1>
          <p role="alert" className="mt-2 text-sm">{loaded.text}</p>
          {!signedOut && (
            <div className="mt-4">
              <KitButton wide kind="primary" onClick={() => (loaded.slug === undefined ? leave() : void store.enter(loaded.slug))}>
                {loaded.slug === undefined ? "Back to your workspaces" : "Open the workspace"}
              </KitButton>
            </div>
          )}
        </>
      );
    }
    const workspace = loaded.kind === "join" ? loaded.link.workspace : loaded.invitation.workspace;
    const role = loaded.kind === "join" ? loaded.link.role : loaded.invitation.role;
    const by = loaded.kind === "join" ? loaded.link.createdBy.name : (loaded.invitation.inviter?.name ?? null);
    const closed = loaded.kind === "invite" ? stateWords(loaded.invitation.state) : null;
    return (
      <>
        <p className="text-xs text-muted">{by === null ? "You are invited to" : `${by || "Somebody"} invites you to`}</p>
        <h1 className="mt-1 text-xl font-semibold wrap-anywhere">{workspace.name}</h1>
        <p className="mt-2 text-sm">
          You will join as <strong>{ROLE_NAME[role]}</strong>.
        </p>
        {loaded.kind === "invite" && closed === null && <p className="mt-1 text-xs text-faint">The invitation is good until {day(loaded.invitation.expiresAt)}.</p>}
        {closed !== null && <p role="alert" className="mt-3 text-sm">{closed}</p>}
        {error !== null && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        {signedOut ? (
          <p className="mt-3 text-sm text-muted">Sign in below to join.</p>
        ) : (
          <div className="mt-4 flex flex-col gap-4">
            {closed === null && (
              <KitButton wide kind="finish" disabled={busy} busy={busy} onClick={() => void accept()}>
                Join {workspace.name}
              </KitButton>
            )}
            {closed === null && loaded.kind === "invite" && (
              <FootActs danger={{ label: "Decline", onPress: () => void decline() }} />
            )}
            <button type="button" onClick={leave} className={`tap min-h-9 text-sm ${LINK}`}>
              Not now
            </button>
          </div>
        )}
      </>
    );
  }
}
