import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { kindName, refusalWords, signinWords, timeLeft } from "./model";
import { QrCode } from "./QrCode";
import type { SigninStart, SigninState } from "./types";

const AGAIN_MS = 1_500;

export function ScanSignin({ agentId, kind, onDone }: { agentId: string; kind: string; onDone: () => void }): ReactNode {
  const [region, setRegion] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  if (kind === "lark" && region === null) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setRegion("feishu")}>Feishu</Button>
        <Button size="sm" onClick={() => setRegion("lark")}>Lark</Button>
      </div>
    );
  }
  return <Scan key={attempt} agentId={agentId} kind={kind} region={region} onAgain={() => setAttempt(attempt + 1)} onDone={onDone} />;
}

function Scan({ agentId, kind, region, onAgain, onDone }: { agentId: string; kind: string; region: string | null; onAgain: () => void; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [start, setStart] = useState<SigninStart | null>(null);
  const [status, setStatus] = useState<SigninState>({ status: "waiting" });
  const [failed, setFailed] = useState<string | null>(null);
  const asked = useRef<Promise<SigninStart> | null>(null);
  const over = status.status === "done" || status.status === "error" || failed !== null;
  const now = useNow(!over);
  const left = start === null ? null : timeLeft(start.expiresAt, Math.max(now, Date.now()));
  const expired = start !== null && left === null && !over;
  const done = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    let live = true;
    mounted.current = true;
    let timer: number | undefined;
    let signinId: string | null = null;
    const ended = (cause: unknown): void => {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (live) setFailed(ApiError.isApiError(cause) && cause.status === 404 ? "This sign-in is over. Get a new code." : refusalWords(cause));
    };
    const ask = (id: string): void => {
      store.client.messengers.signinState(w, id).then(
        (next) => {
          if (!live) return;
          setStatus(next);
          if (next.status === "done") done.current = true;
          else if (next.status !== "error") timer = window.setTimeout(() => ask(id), AGAIN_MS);
        },
        (cause) => {
          // A read that did not arrive is asked again; a refusal is the end.
          if (live && (!ApiError.isApiError(cause) || cause.status >= 500)) timer = window.setTimeout(() => ask(id), AGAIN_MS * 2);
          else ended(cause);
        },
      );
    };
    asked.current ??= store.client.messengers.signin(w, agentId, kind, region);
    asked.current.then((made) => {
      // Closed before the answer: what was begun is ended.
      if (!mounted.current) void store.client.messengers.cancel(w, made.signinId).catch(() => {});
      if (!live) return;
      signinId = made.signinId;
      setStart(made);
      ask(made.signinId);
    }, ended);
    return () => {
      live = false;
      mounted.current = false;
      window.clearTimeout(timer);
      if (signinId !== null && !done.current) void store.client.messengers.cancel(w, signinId).catch(() => {});
    };
  }, [store, w, agentId, kind, region]);

  const bad = failed ?? (status.status === "error" ? signinWords(status, kind) : expired ? "This code ran out." : null);
  if (bad !== null) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-sm text-danger">{bad}</p>
        <Button size="sm" onClick={onAgain}>Get a new code</Button>
      </div>
    );
  }
  if (status.status === "done") {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="status" className="text-sm">Connected. The bot listens within half a minute.</p>
        <Button size="sm" tone="primary" onClick={onDone}>Close</Button>
      </div>
    );
  }
  if (start === null) return <Skeleton rows={4} />;
  return (
    <div className="flex flex-col gap-3">
      {status.status === "waiting" && <QrCode text={start.qr} label={`QR code to scan with ${kindName(kind)}`} />}
      <p role="status" className="text-center text-sm">{signinWords(status, kind)}</p>
      {left !== null && <p className="text-center text-xs text-faint tabular-nums">The code works for {left}</p>}
    </div>
  );
}
