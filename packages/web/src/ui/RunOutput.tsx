import { Square, SquareTerminal, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { errorText } from "../http";
import { exitFailed, exitSays, type RunEnd, type RunPhase, type RunRecord } from "../runs";
import { screenText, withoutTail } from "@reemoat/protocol";
import { Icon, IconButton, Spinner } from "./bits";
import type { RunAccess } from "./runContext";
import { toast } from "./Toast";

const HELD_CHARS = 256 * 1024;

const DRAW_EVERY_MS = 100;

export function RunOutput({
  access,
  record,
  phase,
}: {
  access: RunAccess;
  record: RunRecord;
  phase: RunPhase;
}): ReactNode {
  const live = useLiveOutput(access, record, phase);
  const end: RunEnd | null = record.exit ?? live.end;
  const ended = end !== null;
  const tail = record.exit?.tail ?? null;
  const raw = tail === null || (live.raw.length > tail.length && live.raw.endsWith(tail)) ? live.raw : tail;
  const shown = useMemo(() => withoutTail(screenText(raw), "\n"), [raw]);
  const [stopping, setStopping] = useState(false);

  const box = useRef<HTMLPreElement | null>(null);
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const element = box.current;
    if (element !== null && pinned.current) element.scrollTop = element.scrollHeight;
  }, [shown]);

  const stop = (): void => {
    setStopping(true);
    void access
      .stop(record.runId)
      .catch((cause: unknown) => toast("error", errorText(cause)))
      .finally(() => setStopping(false));
  };

  const running = phase === "live" && !ended;
  return (
    <div className="mt-1.5 mb-2 rounded-lg bg-(--well,var(--color-plate))">
      <div className="flex items-start">
        <pre
          ref={box}
          onScroll={(event) => {
            const element = event.currentTarget;
            pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 4;
          }}
          className="max-h-52 min-w-0 flex-1 overflow-auto px-bar-2.5 py-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere"
        >
          {shown.length > 0 ? shown : <span className="text-faint">{running ? "No output yet" : "No output"}</span>}
        </pre>
        <div className="flex shrink-0 items-center gap-1 p-1">
          {running && access.admin && (
            <IconButton icon={Square} label="Stop command" size="sm" onClick={stop} disabled={stopping} />
          )}
          {access.admin && access.available && (
            <IconButton
              icon={SquareTerminal}
              label="Open in terminal"
              size="sm"
              active={access.terminal === record.runId}
              onClick={() => access.openTerminal(record.runId)}
            />
          )}
        </div>
      </div>
      <div className="flex min-h-7 items-center gap-2 border-t border-edge px-2.5 text-2xs">
        <RunStatus phase={phase} end={end} reached={live.reached} />
      </div>
    </div>
  );
}

function RunStatus({ phase, end, reached }: { phase: RunPhase; end: RunEnd | null; reached: boolean }): ReactNode {
  if (end !== null) {
    return exitFailed(end) ? (
      <span className="flex items-center gap-1 text-fg/85">
        <Icon as={X} size={11} className="text-fg" />
        {exitSays(end)}
      </span>
    ) : (
      <span className="text-faint">{exitSays(end)}</span>
    );
  }
  if (phase === "interrupted") return <span className="text-faint">Interrupted</span>;
  if (!reached) return <span className="text-faint">Not reachable</span>;
  return (
    <span className="flex items-center gap-1.5 text-faint">
      <Spinner />
      Running
    </span>
  );
}

function useLiveOutput(
  access: RunAccess,
  record: RunRecord,
  phase: RunPhase,
): { raw: string; end: RunEnd | null; reached: boolean } {
  const [raw, setRaw] = useState("");
  const [end, setEnd] = useState<RunEnd | null>(null);
  const [reached, setReached] = useState(true);
  const wanted = access.admin && (phase === "live" || (phase === "ended" && record.exit?.tail == null));
  const { runId } = record;

  useEffect(() => {
    if (!wanted) return;
    const decoder = new TextDecoder();
    let held = "";
    let timer: ReturnType<typeof setTimeout> | null = null;
    const draw = (): void => {
      timer = null;
      setRaw(held);
    };
    const attach = access.attach(runId, 0, {
      hello: () => {},
      output: (bytes) => {
        held += decoder.decode(bytes, { stream: true });
        if (held.length > HELD_CHARS) {
          const cut = held.indexOf("\n", held.length - HELD_CHARS);
          held = held.slice(cut === -1 ? held.length - HELD_CHARS : cut + 1);
        }
        timer ??= setTimeout(draw, DRAW_EVERY_MS);
      },
      exit: (code, signal) => {
        if (timer !== null) clearTimeout(timer);
        draw();
        setEnd({ code, signal });
      },
      state: (state) => setReached(state !== "gone"),
    });
    return () => {
      if (timer !== null) {
        clearTimeout(timer);
        setRaw(held);
      }
      attach?.close();
    };
  }, [runId, wanted]);

  return { raw, end, reached };
}
