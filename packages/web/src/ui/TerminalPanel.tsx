import { Square, X } from "lucide-react";
import { useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { errorText } from "../http";
import { exitSays, type RunEnd } from "../runs";
import type { RunAttach } from "../runSocket";
import { subscribeTheme } from "../theme";
import { IconButton, Spinner } from "./bits";
import { useLeaving } from "./leaving";
import { LAYER, useDismissible } from "./overlay";
import { PaneHandle } from "./PaneHandle";
import { RunContext, type RunAccess } from "./runContext";
import { useSheetGesture, useSlideSheet } from "./sheetDrag";
import { SHEET_MS } from "./sheetMotion";
import { terminalTheme } from "./terminalLook";
import { terminalPane } from "./terminalWidth";
import { toast } from "./Toast";

/** Docked width from md, on its own custom property; it shares the background panel's gutter side, never at once (Q3.757). */
export const TERMINAL_PANEL_WIDTH = "md:w-[var(--term-fit)]";
/** The width plus the right inset, as TASK_PANEL_GUTTER's. */
export const TERMINAL_PANEL_GUTTER = "md:pr-[calc(var(--term-fit)+0.75rem)]";

/**
 * The side terminal on one run, opened only from its card's terminal button: a sheet below md, docked right from md, a
 * `menu` layer as the background panel is, which it replaces rather than stacks beside.
 */
export function TerminalPanel({ runId, onClose }: { runId: string | null; onClose: () => void }): ReactNode {
  const open = runId !== null;
  // The run being left stays drawn through the exit.
  const last = useRef<string | null>(runId);
  if (runId !== null) last.current = runId;
  const shownRun = runId ?? last.current;
  const access = useContext(RunContext);
  const { shown, leaving, onAnimationEnd } = useLeaving(open, SHEET_MS);
  useDismissible("menu", onClose, shown);
  const panelRef = useRef<HTMLElement | null>(null);
  const grabber = useRef<HTMLSpanElement | null>(null);
  const scrimRef = useRef<HTMLElement | null>(null);
  const geometry = useSlideSheet(panelRef, "down", onClose, { scrim: scrimRef, open });
  const drag = useSheetGesture<HTMLElement>({ axis: "down", enabled: open, geometry, gate: grabber, held: panelRef, scrim: scrimRef });
  if (!shown || shownRun === null || access === null) return null;
  return createPortal(
    <>
      <div
        ref={drag.scrim.ref}
        {...drag.scrim.bind}
        aria-hidden={true}
        className={`${
          leaving ? "animate-scrim-out pointer-events-none" : "animate-scrim"
        } fixed inset-0 touch-none bg-scrim md:hidden ${LAYER.overlay}`}
        onClick={leaving ? undefined : onClose}
      />
      <aside
        ref={drag.ref}
        {...drag.bind}
        aria-label="Terminal"
        onAnimationEnd={onAnimationEnd}
        className={`pb-[max(0.75rem,env(safe-area-inset-bottom))] ${leaving ? "animate-sheet-out" : "animate-sheet"} fixed inset-x-0 bottom-0 flex h-[92dvh] min-h-0 flex-col overflow-hidden rounded-t-2xl border-t border-edge bg-surface shadow-2xl ${TERMINAL_PANEL_WIDTH} md:top-3 md:right-3 md:bottom-3 ${leaving ? "md:animate-rise-out" : "md:animate-rise"} md:left-auto md:h-auto md:rounded-2xl md:border md:pb-0 md:shadow-lg ${LAYER.overlay}`}
        role="dialog"
      >
        <TerminalBody key={shownRun} runId={shownRun} access={access} onClose={onClose} grabber={grabber} />
      </aside>
      <PaneHandle
        pane={terminalPane}
        label="Terminal width"
        sign={-1}
        className={`fixed hidden w-2 translate-x-1/2 md:top-6 md:bottom-6 md:[@media(pointer:fine)]:block ${LAYER.overlay}`}
        style={{ right: "calc(var(--term-fit) + 0.75rem)" }}
      />
    </>,
    document.body,
  );
}

const GRABBER_BELOW_MD = "absolute top-1 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-edge-strong md:hidden";

// The background panel's head, spelled out at the same 44px.
const PANEL_HEAD = "relative flex min-h-11 shrink-0 touch-none items-center gap-2 border-b border-edge px-4 sm:px-5";

type Phase = "loading" | "live" | "gone" | "failed";

function TerminalBody({
  runId,
  access,
  onClose,
  grabber,
}: {
  runId: string;
  access: RunAccess;
  onClose: () => void;
  grabber: RefObject<HTMLSpanElement | null>;
}): ReactNode {
  const record = access.record(runId);
  const host = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [end, setEnd] = useState<RunEnd | null>(null);
  const [stopping, setStopping] = useState(false);
  const shownEnd: RunEnd | null = end ?? record?.exit ?? null;
  const command = record?.command ?? "";

  useEffect(() => {
    let disposed = false;
    let teardown = (): void => {};
    void import("./xterm").then(
      ({ FitAddon, Terminal, installTerminalCss }) => {
        const node = host.current;
        if (disposed || node === null) return;
        installTerminalCss();
        const look = getComputedStyle(node);
        const read = (token: string): string => getComputedStyle(document.documentElement).getPropertyValue(token);
        const term = new Terminal({
          fontFamily: look.fontFamily,
          fontSize: Number.parseFloat(look.fontSize),
          theme: terminalTheme(read),
          scrollback: 5_000,
          cursorBlink: false,
        });
        const fit = new FitAddon();
        term.loadAddon(fit);
        term.open(node);
        const untheme = subscribeTheme(() => {
          term.options.theme = terminalTheme(read);
        });
        let attach: RunAttach | null = null;
        let told = false;
        const sendSize = (): void => {
          attach?.send({ t: "resize", cols: term.cols, rows: term.rows });
        };
        const refit = (): void => {
          try {
            fit.fit();
          } catch {
            // A panel mid-exit has no size to fit; the next observation does.
          }
        };
        const observer = new ResizeObserver(refit);
        observer.observe(node);
        term.onResize(sendSize);
        term.onData((data) => {
          attach?.send({ t: "in", data });
        });
        attach = access.attach(runId, 0, {
          hello: (run) => {
            if (run.exit !== null) term.options.disableStdin = true;
            setPhase("live");
            sendSize();
          },
          output: (bytes, _at, lost) => {
            if (lost > 0 && !told) {
              told = true;
              term.write("\u001b[2m(earlier output is no longer kept)\u001b[0m\r\n");
            }
            term.write(bytes);
          },
          exit: (code, signal) => {
            term.options.disableStdin = true;
            setEnd({ code, signal });
          },
          state: (state) => {
            if (state === "gone") setPhase("gone");
          },
        });
        refit();
        term.focus();
        // The terminal takes every key, Escape included: the shell's shortcuts and its blur must not see one (keyboard.ts).
        const keep = (event: KeyboardEvent): void => event.stopPropagation();
        node.addEventListener("keydown", keep);
        teardown = () => {
          node.removeEventListener("keydown", keep);
          observer.disconnect();
          untheme();
          attach?.close();
          term.dispose();
        };
      },
      () => {
        if (!disposed) setPhase("failed");
      },
    );
    return () => {
      disposed = true;
      teardown();
    };
    // One terminal per run: `access` changes with every event, the socket and the terminal do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const stop = (): void => {
    setStopping(true);
    void access
      .stop(runId)
      .catch((cause: unknown) => toast("error", errorText(cause)))
      .finally(() => setStopping(false));
  };

  const running = shownEnd === null && phase !== "gone" && phase !== "failed";
  return (
    <>
      <div className={PANEL_HEAD}>
        <span ref={grabber} aria-hidden className={GRABBER_BELOW_MD} />
        <h2 className="min-w-0 flex-1 truncate font-mono text-2xs" title={command}>
          {command}
        </h2>
        <span className="shrink-0 text-2xs text-faint">
          {shownEnd !== null ? exitSays(shownEnd) : phase === "gone" ? "Not reachable" : phase === "loading" ? <Spinner /> : null}
        </span>
        {running && <IconButton icon={Square} label="Stop command" onClick={stop} size="sm" disabled={stopping} />}
        <IconButton icon={X} label="Close terminal" onClick={onClose} size="sm" />
      </div>
      {phase === "failed" ? (
        <p className="px-4 py-4 text-2xs text-faint">The terminal could not be loaded.</p>
      ) : (
        // text-xs and font-mono are read off this node for the terminal's own type, so it follows the scale under a finger too.
        <div ref={host} className="min-h-0 flex-1 bg-surface px-2 py-2 font-mono text-xs" />
      )}
    </>
  );
}
