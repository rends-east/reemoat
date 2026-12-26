import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { useRefusal } from "../account/bits";
import type { Machine } from "../types";
import type { MachineDaemon } from "./daemon";

interface View {
  state: "current" | "waiting" | "updating" | "failed" | "off" | "unsupported";
  reason: string;
  wanted: string | null;
  version: string;
  enabled: boolean;
  locked: boolean;
}

const ROW = "flex min-h-11 flex-wrap items-center gap-2 px-3 py-2 text-sm";

function words(view: View): string {
  switch (view.state) {
    case "current":
      return "Up to date";
    case "waiting":
      return `Waiting for ${view.reason}`;
    case "updating":
      return `Updating to ${view.wanted ?? "a newer version"}`;
    case "failed":
      return `Did not update: ${view.reason}`;
    case "off":
      return view.locked ? "Off in daemon.env" : "Off";
    case "unsupported":
      return `Cannot update itself: ${view.reason}`;
  }
}

/** `told` is what the server last heard, which moving makes worth asking the machine again. */
export function SelfUpdate({ daemon, told }: { daemon: MachineDaemon; told: Machine["update"] }): ReactNode {
  const refusal = useRefusal();
  const [view, setView] = useState<View | "by hand" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heard = JSON.stringify(told ?? null);
  useEffect(() => {
    let gone = false;
    daemon
      .request<View>("/self-update")
      .then((next) => !gone && setView(next))
      .catch((cause: unknown) => {
        // A daemon from before it updated itself has no such route.
        if (!gone && ApiError.isApiError(cause) && cause.status === 404) setView("by hand");
      });
    return () => {
      gone = true;
    };
  }, [daemon, heard]);

  const send = async (body: { on?: boolean }): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      setView(await daemon.request<View>("/self-update", { method: "POST", body: JSON.stringify(body) }));
    } catch (cause) {
      setError(refusal(cause));
    }
    setBusy(false);
  };

  if (view === null) return null;
  if (view === "by hand") {
    return (
      <p className="text-sm text-muted">
        This version does not update itself. On the machine, in the Reemoat folder, run <code className="font-mono">deploy/deploy.sh</code>.
      </p>
    );
  }
  const newer = view.wanted !== null && view.wanted !== view.version;
  return (
    <div className="divide-y divide-edge rounded-lg border border-edge">
      <div className={ROW}>
        <span role="status" className="min-w-0 flex-1 wrap-anywhere">{words(view)}</span>
        {view.state === "waiting" && newer && <Button size="sm" disabled={busy} onClick={() => void send({})}>Update now</Button>}
        {view.state === "failed" && <Button size="sm" disabled={busy} onClick={() => void send({})}>Try again</Button>}
      </div>
      {!view.locked && (
        <label className={ROW}>
          <span className="min-w-0 flex-1">Update itself when the server is newer</span>
          <input type="checkbox" className={CHECKBOX} checked={view.enabled} disabled={busy} onChange={(event) => void send({ on: event.target.checked })} />
        </label>
      )}
      {error !== null && <p role="alert" className="px-3 py-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
