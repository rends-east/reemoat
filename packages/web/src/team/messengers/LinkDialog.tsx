import { Copy, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Icon, IconButton, LINK, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { copy, Modal } from "../parts";
import { botAddress, kindName, linkCommand, linkedNow, refusalWords, timeLeft } from "./model";
import type { AccountLink, Bot } from "./types";

const LOOK_MS = 4_000;

export function LinkDialog({ bot, links, onClose, onLinked }: { bot: Bot; links: readonly AccountLink[]; onClose: () => void; onLinked: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [before] = useState(() => new Set(links.map((one) => one.id)));
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<AccountLink | null>(null);
  const [attempt, setAttempt] = useState(0);
  const asked = useRef<{ attempt: number; made: Promise<{ code: string; expiresAt: number }> } | null>(null);
  const now = useNow(done === null);
  // The tick redraws; the clock is read as it is, since the code arrived between two of them.
  const left = code === null ? null : timeLeft(code.expiresAt, Math.max(now, Date.now()));

  const failed = useCallback(
    (cause: unknown): void => {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalWords(cause));
    },
    [store],
  );

  useEffect(() => {
    let live = true;
    // Taking a code ends the one before, so one is asked for once however often this runs.
    if (asked.current?.attempt !== attempt) asked.current = { attempt, made: store.client.messengers.code(w, bot.id) };
    asked.current.made.then(
      (made) => live && setCode(made),
      (cause) => live && failed(cause),
    );
    return () => {
      live = false;
    };
  }, [store, w, bot.id, attempt, failed]);

  useEffect(() => {
    if (done !== null) return;
    let live = true;
    const look = (): void =>
      void store.client.messengers.links(w).then(
        (all) => {
          const found = linkedNow(before, all, bot.id);
          if (!live || found === undefined) return;
          setDone(found);
          onLinked();
        },
        // Asked again in a moment.
        () => {},
      );
    look();
    const timer = window.setInterval(look, LOOK_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [store, w, bot.id, before, done, state.messengerTick]);

  const name = kindName(bot.kind);
  return (
    <Modal title={`Link your ${name} account`} onClose={onClose}>
      {done !== null ? (
        <div className="flex flex-col items-start gap-3">
          <p role="status" className="text-sm">Linked: {done.accountName || `your ${name} account`} can now write to this agent.</p>
          <Button size="sm" tone="primary" onClick={onClose}>Done</Button>
        </div>
      ) : error !== null ? (
        <p role="alert" className="text-sm text-danger">{error}</p>
      ) : code === null ? (
        <Skeleton rows={3} />
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm">
            In {name}, send this to <strong>{botAddress(bot)}</strong> in a private chat, not in a group:
          </p>
          {left === null ? (
            <p role="alert" className="text-sm text-danger">This code has run out.</p>
          ) : (
            <>
              <div className="flex max-w-full items-center gap-2 rounded-lg border border-edge bg-raised py-1 pr-1 pl-3">
                <code className="font-mono text-lg font-semibold wrap-anywhere">{linkCommand(code.code)}</code>
                <IconButton icon={Copy} label="Copy the message" size="nav" onClick={() => copy(linkCommand(code.code), "Message")} />
              </div>
              <p className="text-xs text-muted tabular-nums">Works once, for {left}. Do not give it to anybody.</p>
              <p role="status" className="text-xs text-muted">This window says so when it has worked.</p>
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {bot.kind === "telegram" && bot.handle !== "" && (
              <a href={`https://t.me/${encodeURIComponent(bot.handle)}`} target="_blank" rel="noreferrer" className={`tap inline-flex items-center gap-1 text-sm ${LINK}`}>
                Open in Telegram
                <Icon as={ExternalLink} size={13} />
              </a>
            )}
            <Button
              size="sm"
              onClick={() => {
                setCode(null);
                setAttempt(attempt + 1);
              }}
            >
              New code
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
