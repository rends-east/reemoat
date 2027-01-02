import { Check, ChevronDown, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { optionShortcut } from "../keys";
import { COLUMN, Icon, IconButton, Spinner } from "./bits";
import { focusWorthKeeping } from "./composing";
import { currentLayers, decisionShortcutsEnabled, useDismissible } from "./overlay";

export interface AskOption {
  id: string;
  label: string;
  description?: string | null;
  hint?: string | null;
  chosen?: boolean;
  mark?: "one" | "many" | null;
  busy?: boolean;
  leading?: boolean;
  primary?: boolean;
  onPick: () => void;
}

export type AskLayout = "rows" | "buttons";

const BOX_MAX = {
  normal: "max-h-[min(70dvh,100%)]",
  tall: "max-h-[min(88dvh,100%)]",
} as const;

export type AskSize = keyof typeof BOX_MAX;

const KEYS_ONLY = "pointer-coarse:hidden";

const ROW = "border-edge-strong bg-surface text-fg hover:wash-hover";

const CHOSEN = "border-brand bg-chosen text-fg ring-1 ring-brand ring-inset hover:bg-chosen";

export function AskCard({
  title,
  detail,
  agent,
  collapsed,
  onToggle,
  onDismiss,
  dismissLabel,
  dismissDisabled = false,
  dismissBusy = false,
  more,
  options,
  layout = "rows",
  busy,
  context,
  extra,
  actions,
  size = "normal",
  onHeight,
  typing = false,
  inline = false,
}: {
  title: string;
  detail?: ReactNode;
  agent?: string;
  collapsed: boolean;
  onToggle: (next: boolean) => void;
  onDismiss: () => void;
  dismissLabel: string;
  dismissDisabled?: boolean;
  dismissBusy?: boolean;
  more: number;
  options: AskOption[];
  layout?: AskLayout;
  busy: boolean;
  context?: ReactNode;
  extra?: ReactNode;
  actions?: ReactNode;
  size?: AskSize;
  onHeight?: (px: number) => void;
  typing?: boolean;
  inline?: boolean;
}): ReactNode {
  const headingId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);

  const heightOut = useRef(onHeight);
  heightOut.current = onHeight;
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (panel === null || typeof ResizeObserver === "undefined") return;
    const send = (): void => heightOut.current?.(panel.offsetHeight);
    send();
    const observer = new ResizeObserver(send);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      heightOut.current?.(0);
    };
  }, [collapsed]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (panel !== null) heightOut.current?.(panel.offsetHeight);
  });

  useEffect(() => {
    if (collapsed || busy || inline) return;
    const onKey = (event: KeyboardEvent): void => {
      if (!decisionShortcutsEnabled(currentLayers())) return;
      const index = optionShortcut(event, event.target, options.length);
      if (index === null) return;
      const option = options[index];
      if (option === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      option.onPick();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useDismissible("ask", () => onToggle(true), !collapsed && !inline);

  const moreNow = useRef(more);
  useEffect(() => {
    moreNow.current = more;
  });

  useEffect(() => {
    if (inline) return;
    const previous = document.activeElement;
    return () => {
      const active = document.activeElement;
      if (active !== null && active !== document.body) return;
      if (moreNow.current > 0) return;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
      else document.body.focus();
    };
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel === null || inline) return;
    const frame = requestAnimationFrame(() => {
      if (panel.contains(document.activeElement)) return;
      if (focusWorthKeeping(document.activeElement)) return;
      panel.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [collapsed]);

  const [spoken, setSpoken] = useState("");
  const waiting = `${title} — ${agent === undefined || agent.length === 0 ? "the agent" : agent} is waiting for an answer`;
  useEffect(() => {
    if (!inline) setSpoken(waiting);
  }, [waiting, inline]);

  const toggle = (
    <IconButton
      icon={collapsed ? ChevronRight : ChevronDown}
      size="lg"
      onClick={() => onToggle(!collapsed)}
      title={collapsed ? "Show the question" : "Fold it away and read the conversation"}
      label={collapsed ? "Expand this request" : "Collapse this request"}
      expanded={!collapsed}
    />
  );

  const controls = (withCancel: boolean): ReactNode => (
    <div className="flex shrink-0 items-center gap-1">
      {more > 0 && !inline && <MoreWaiting count={more} />}
      {!inline && toggle}
      {withCancel && cancel}
    </div>
  );

  const cancel = (
    <span className="relative ml-1 flex items-center border-l border-edge/60 pl-1">
      <IconButton
        icon={X}
        size="lg"
        onClick={onDismiss}
        disabled={dismissDisabled || dismissBusy}
        title={dismissLabel}
        label={dismissLabel}
      />
      {dismissBusy && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Spinner />
        </span>
      )}
    </span>
  );

  return (
    <div className={inline ? "relative w-full" : `pointer-events-none absolute inset-0 ${COLUMN} flex flex-col justify-end px-4 pb-2`}>
      {collapsed && !inline ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-labelledby={headingId}
          tabIndex={-1}
          className="animate-rise pointer-events-auto flex min-h-11 w-full shrink-0 items-center gap-1 rounded-lg bg-surface py-1.5 pr-1 pl-3 shadow-2xl outline-none"
        >
          <span id={headingId} className="min-w-0 flex-1 text-xs font-medium wrap-anywhere">{title}</span>
          {detail !== undefined && detail !== null && (
            <span className="shrink-0 text-2xs text-faint">{detail}</span>
          )}
          {controls(false)}
        </div>
      ) : (
        <div
          ref={panelRef}
          role="dialog"
          aria-labelledby={headingId}
          tabIndex={-1}
          className={`pointer-events-auto flex w-full ${inline ? "" : `animate-rise ${BOX_MAX[size]} shadow-2xl`} min-h-0 flex-col overflow-hidden rounded-lg bg-surface outline-none`}
        >
          <div className="flex shrink-0 items-start gap-1 px-3 pt-2.5 pb-2">
            <div className="mt-1 min-w-0 flex-1">
              <p id={headingId} className="text-sm font-medium wrap-anywhere">{title}</p>
              {detail !== undefined && detail !== null && (
                <div className="mt-0.5 text-2xs text-faint">{detail}</div>
              )}
            </div>
            {controls(true)}
          </div>

          {context !== undefined && context !== null && (
            <div className="min-h-12 flex-1 overflow-y-auto border-t border-edge/60 px-bar-3 py-2.5">
              {context}
            </div>
          )}

          {((layout === "rows" && options.length > 0) || (extra !== undefined && extra !== null)) && (
            <div className="max-h-[45vh] min-h-0 space-y-1.5 overflow-y-auto border-t border-edge/60 px-bar-3 py-2.5">
              {layout === "rows" && options.length > 0 && (
                <div
                  className={`space-y-1.5 transition-opacity duration-150 ${typing ? "[@media(pointer:coarse)]:opacity-35" : ""}`}
                >
                  {options.map((option, index) => (
                    <OptionRow key={option.id} option={option} index={index} disabled={busy} />
                  ))}
                </div>
              )}
              {extra}
            </div>
          )}

          {(layout === "buttons" || (actions !== undefined && actions !== null)) && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-edge/60 px-3 py-2.5">
            {layout === "buttons" && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {options.map((option, index) =>
                    option.leading === true ? (
                      <OptionButton key={option.id} option={option} index={index} disabled={busy} />
                    ) : null,
                  )}
                </div>
                <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                  {options.map((option, index) =>
                    option.leading === true ? null : (
                      <OptionButton key={option.id} option={option} index={index} disabled={busy} />
                    ),
                  )}
                </div>
              </>
            )}
            {actions}
          </div>
          )}
        </div>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {spoken}
      </p>
    </div>
  );
}

function MoreWaiting({ count }: { count: number }): ReactNode {
  const says = `${count} more request${count === 1 ? "" : "s"} waiting after this one`;
  return (
    <span
      title={says}
      className="shrink-0 rounded-sm bg-raised px-1.5 py-0.5 text-2xs text-muted tabular-nums"
    >
      <span aria-hidden={true}>+{count}</span>
      <span className="sr-only">{says}</span>
    </span>
  );
}

function OptionRow({
  option,
  index,
  disabled,
}: {
  option: AskOption;
  index: number;
  disabled: boolean;
}): ReactNode {
  return (
    <button
      onClick={option.onPick}
      disabled={disabled}
      title={option.hint !== undefined && option.hint !== null && option.hint !== option.label ? option.hint : undefined}
      role={option.mark === "many" ? "checkbox" : undefined}
      aria-checked={option.mark === "many" ? option.chosen === true : undefined}
      aria-pressed={option.mark === "one" ? option.chosen === true : undefined}
      className={`tap relative flex min-h-11 w-full items-start gap-2.5 rounded-md border px-3 py-2 text-left disabled:opacity-40 ${
        option.primary === true ? "border-brand bg-brand text-on-brand hover:bg-brand-hover" : askRowTone(option.chosen === true)
      }`}
    >
      {option.busy === true && (
        <span className="absolute top-1/2 left-1 -translate-y-1/2">
          <Spinner />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium wrap-anywhere">{option.label}</span>
        {option.description !== null && option.description !== undefined && (
          <span
            className={`mt-0.5 block text-2xs wrap-anywhere ${option.primary === true ? "text-on-brand" : "text-muted"}`}
          >
            {option.description}
          </span>
        )}
      </span>
      {index < 9 && (
        <span
          className={`mt-0.5 shrink-0 text-2xs tabular-nums ${KEYS_ONLY} ${
            option.primary === true ? "text-on-brand" : "text-faint"
          }`}
        >
          {index + 1}
        </span>
      )}
      <ChoiceMark mark={option.mark} chosen={option.chosen === true} className="mt-0.5" />
    </button>
  );
}

export function askRowTone(chosen: boolean): string {
  return chosen ? CHOSEN : ROW;
}

export function ChoiceMark({
  mark,
  chosen,
  className = "",
}: {
  mark: AskOption["mark"];
  chosen: boolean;
  className?: string;
}): ReactNode {
  if (mark === undefined || mark === null) return null;
  return (
    <span
      aria-hidden={true}
      className={`flex h-4 w-4 shrink-0 items-center justify-center ${
        mark === "many" ? "rounded-none" : "rounded-full"
      } ring-1 ring-inset ${chosen ? "bg-brand ring-brand" : "ring-edge-strong"} ${className}`.trimEnd()}
    >
      {chosen &&
        (mark === "many" ? (
          <Icon as={Check} size={11} className="text-on-brand" />
        ) : (
          <span className="block h-1.5 w-1.5 rounded-full bg-on-brand" />
        ))}
    </span>
  );
}

function OptionButton({
  option,
  index,
  disabled,
}: {
  option: AskOption;
  index: number;
  disabled: boolean;
}): ReactNode {
  return (
    <button
      onClick={option.onPick}
      disabled={disabled}
      title={option.hint !== undefined && option.hint !== null && option.hint !== option.label ? option.hint : undefined}
      className={`tap relative flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs font-medium disabled:opacity-40 ${
        option.primary === true
          ? "bg-brand text-on-brand hover:bg-brand-hover"
          :
            "border border-edge-strong bg-surface text-fg hover:wash-hover"
      }`}
    >
      {option.busy === true && (
        <span className="absolute left-1.5 flex items-center">
          <Spinner />
        </span>
      )}
      {option.label}
      {index < 9 && (
        <span className={`tabular-nums ${KEYS_ONLY} ${option.primary === true ? "text-on-brand" : "text-faint"}`}>
          {index + 1}
        </span>
      )}
    </button>
  );
}

export function AskAction({
  onClick,
  disabled = false,
  busy = false,
  tone = "plain",
  title,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: "plain" | "quiet" | "primary";
  title?: string;
  children: ReactNode;
}): ReactNode {
  const look =
    tone === "primary"
      ?
        "bg-brand text-on-brand hover:bg-brand-hover"
      : tone === "quiet"
        ? "text-muted hover:bg-hover hover:text-fg"
        :
          "text-muted hover:bg-fill-hover hover:text-fg bg-fill";
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`tap press relative flex min-h-11 items-center gap-1 rounded-md px-3 text-xs font-medium disabled:opacity-40 ${look}`}
    >
      {busy && (
        <span className="absolute left-2 flex items-center">
          <Spinner />
        </span>
      )}
      {children}
    </button>
  );
}
