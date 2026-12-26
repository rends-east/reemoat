import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown, Spinner } from "../../ui/bits";
import { Pending, useLoad, useRefusal } from "../account/bits";
import { useApp } from "../context";
import type { ConsentScreen } from "./api";
import { ACCESS_WORDS, consentRefusal, safeReturn, type Access, type Asked } from "./model";

const words = (cause: unknown): string => consentRefusal(ApiError.isApiError(cause) ? cause.code : "", cause instanceof Error ? cause.message : String(cause));

/** Stands alone, outside the workspace's pages: a program's browser lands here. */
export function ConsentPage({ asked }: { asked: Asked }): ReactNode {
  const { store } = useApp();
  const screen = useLoad(async () => {
    try {
      return await store.client.connections.screen(asked);
    } catch (cause) {
      // Said in this page's words, with the status kept, so an ended sign-in still goes to the form.
      if (ApiError.isApiError(cause)) throw new ApiError(cause.status, cause.code, words(cause));
      throw cause;
    }
  });
  return (
    <div className="h-dvh overflow-y-auto bg-ink p-4">
      <div className="mx-auto mt-[8vh] w-full max-w-md rounded-xl border border-edge bg-surface p-5 shadow-lg">
        <h1 className="mb-3 text-lg font-semibold">Connect a program</h1>
        {screen.data === null ? <Pending of={screen} /> : <Ask asked={asked} screen={screen.data} />}
      </div>
    </div>
  );
}

function Ask({ asked, screen }: { asked: Asked; screen: ConsentScreen }): ReactNode {
  const { store, state } = useApp();
  const refusal = useRefusal();
  const [access, setAccess] = useState<Access>(screen.access);
  const [workspace, setWorkspace] = useState(() => (screen.workspaces.find((one) => one.id === state.workspace?.id) ?? screen.workspaces[0])?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<"allowed" | "denied" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const leave = (address: string, how: "allowed" | "denied"): void => {
    if (!safeReturn(address)) return setError("That return address cannot be opened.");
    setLeft(how);
    window.location.assign(address);
  };
  const allow = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      leave((await store.client.connections.allow(asked, workspace, access)).redirectTo, "allowed");
    } catch (cause) {
      setError(refusal(cause, words));
    }
    setBusy(false);
  };

  if (left !== null) {
    return (
      <>
        <p role="status" className="text-sm">
          {left === "allowed" ? "Allowed. Return to the program; this tab can be closed." : "Not connected. This tab can be closed."}
        </p>
        <Button size="sm" className="mt-3" onClick={() => window.location.assign("/")}>Open Reemoat</Button>
      </>
    );
  }
  const chosen = screen.workspaces.find((one) => one.id === workspace);
  return (
    <>
      <dl className="mb-4 grid grid-cols-1 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">Program, as it calls itself</dt>
          <dd className="font-medium wrap-anywhere">{screen.client.name}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">You are sent back to</dt>
          <dd className="font-mono text-xs wrap-anywhere">{screen.redirectUri}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Workspace</dt>
          <dd>
            {screen.workspaces.length > 1 ? (
              <Dropdown variant="chip" label="Workspace" items={screen.workspaces.map((one) => ({ value: one.id, label: one.name }))} value={workspace} onChange={setWorkspace} trigger={<span className="text-sm">{chosen?.name}</span>} />
            ) : (
              <span className="font-medium wrap-anywhere">{chosen?.name ?? "None"}</span>
            )}
          </dd>
        </div>
      </dl>
      <fieldset className="mb-4">
        <legend className="mb-1 text-xs text-muted">It may</legend>
        {(["ro", "rw"] as const).map((one) => (
          <label key={one} className="tap flex min-h-9 items-center gap-2 text-sm">
            <input type="radio" name="access" checked={access === one} onChange={() => setAccess(one)} />
            {ACCESS_WORDS[one]}
          </label>
        ))}
        <p className="mt-1 text-xs text-muted">
          It acts as you, with no more than your rights here. It cannot manage members, keys or secrets, delete, or accept anything.
        </p>
      </fieldset>
      {chosen === undefined && (
        <p role="status" className="mb-3 text-sm text-muted">
          {screen.pinned === null ? "You are a member of no workspace a program can be connected to." : "It asked for a workspace you cannot connect it to."}
        </p>
      )}
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button size="sm" disabled={busy} onClick={() => leave(screen.denyTo, "denied")}>Cancel</Button>
        <Button size="sm" tone="primary" disabled={busy || chosen === undefined} onClick={() => void allow()}>
          {busy ? <Spinner /> : "Allow"}
        </Button>
      </div>
    </>
  );
}
