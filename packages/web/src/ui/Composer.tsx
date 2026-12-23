import { Paperclip, RefreshCw, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  addAttachments,
  admitFiles,
  attachmentsFor,
  canSend,
  attachmentsVersion,
  echoAttachments,
  forgetAttachments,
  removeAttachment,
  reorderAttachments,
  restoreAttachments,
  pastedName,
  sendableAttachments,
  subscribeAttachments,
  updateAttachment,
  uploadRetryable,
  type PendingAttachment,
  pasteIsText,
} from "../attach";
import type { DaemonClient } from "../daemon";
import {
  arrivedFor,
  clearEcho,
  doubtSend,
  echoClaimed,
  echoFor,
  echoVersion,
  sendFloor,
  sendKeyFor,
  setEcho,
  subscribeEchoes,
  takeArrived,
  type PendingEcho,
} from "../echo";
import { errorText, isTransportFailure } from "../http";
import { keyOf, type SessionKey, type SessionRef } from "../ids";
import { composerKey, composing } from "../keys";
import {
  ensureMentions,
  filterMentions,
  mentionCompletion,
  mentionListingFor,
  mentionQuery,
  mentionStateFor,
  mentionsVersion,
  subscribeMentions,
} from "../mentions";
import { formatBytes } from "../paths";
import { previewable } from "../preview";
import { askAgain } from "../resend";
import { store, type AgentCommandList, type AppState } from "../store";
import {
  acceptsMidTurn,
  answersRepeats,
  canCancelTurn,
  cancelInFlight,
  MAX_PROMPT_ATTACHMENTS,
  MAX_UPLOAD_BYTES,
  resumeStalled,
  needsHuman,
  showsWorking,
  turnInFlight,
  waitingForDaemon,
  type AgentConfigOption,
  type StoredEvent,
} from "../wire";
import { AgentConfigBar, applyConfigChange } from "./AgentConfigBar";
import { choiceRefusal, configProse, drawnControls } from "./agentConfig";
import { fitToContent } from "./autosize";
import {
  composerPlaceholder,
  focusWorthKeeping,
  sentText,
  shouldFocusComposer,
  shouldReleaseComposer,
  takeKeyNav,
  VERBATIM_FIELD,
} from "./composing";
import { COLUMN, IconButton, Spinner } from "./bits";
import {
  buildCommands,
  clearsContext,
  completion,
  configChoices,
  filterCommands,
  slashQuery,
  typedConfigCommand,
} from "./commands";
import { CommandMenu } from "./CommandMenu";
import { ImagePreview } from "./ImagePreview";
import { MentionMenu } from "./MentionMenu";
import { SendSlot } from "./SendSlot";
import { slotOccupant } from "./slotSwap";
import { TILE_SHORTCUTS, useTileDrag } from "./tileDrag";
import { toast } from "./Toast";

// Outside the store: a draft outlives an unmount without waking every subscriber per keystroke.
const drafts = new Map<string, string>();

/** A message typed before its conversation existed and refused after it did: the conversation's box opens holding it. */
export function holdDraft(key: string, text: string): void {
  if (text.length > 0) drafts.set(key, text);
}

// A prompt the daemon has not answered, by session: a Stop pressed meanwhile waits for it, since until then there is no turn to cancel.
const sendsInFlight = new Map<string, Promise<void>>();

// The mirror: a Stop the daemon has not answered, by session. A message sent meanwhile waits for it (Q3.701).
const stopsInFlight = new Map<string, Promise<void>>();

/** Past the daemon's own bound on a cancel nobody honours (WEDGED_CANCEL_MS), plus the replacement's start. */
export const STOP_HOLD_MS = 20_000;

/** A message sent after Stop goes after the stop: held until the daemon's cancel has landed, or STOP_HOLD_MS (Q3.701). */
function afterStop(key: SessionKey): Promise<void> {
  return (stopsInFlight.get(key) ?? Promise.resolve()).then(
    () =>
      new Promise<void>((resolve) => {
        const landed = (): boolean => {
          const now = store.getSnapshot().rowsByKey.get(key)?.snapshot;
          return now === undefined || !cancelInFlight(now);
        };
        if (landed()) {
          resolve();
          return;
        }
        const done = (): void => {
          clearTimeout(timer);
          unsubscribe();
          resolve();
        };
        const timer = setTimeout(done, STOP_HOLD_MS);
        const unsubscribe = store.subscribe(() => {
          if (landed()) done();
        });
      }),
  );
}

/** One message under one key, asked again while only the link is failing, where the daemon would know it for the same one (Q3.769). */
export function deliver(ref: SessionRef, daemon: DaemonClient, echo: PendingEcho, files: readonly string[] = []): ReturnType<DaemonClient["prompt"]> {
  const ask = (): ReturnType<DaemonClient["prompt"]> => daemon.prompt(ref.sessionId, echo.text, files, echo.key);
  const row = store.getSnapshot().rowsByKey.get(keyOf(ref))?.snapshot;
  return answersRepeats(row) ? askAgain(ask, () => echoClaimed(echo)) : ask();
}

/**
 * A message composed for the person and sent as theirs, beside the box rather than through it: the draft and its chips stay.
 * The same door as Send (the echo, a Stop still landing, the answer settling the echo); a refusal is a toast, nothing to put back.
 */
export function sendBeside(sessionRef: SessionRef, body: string): Promise<boolean> {
  const daemon = store.daemonFor(sessionRef.machineId);
  if (daemon === undefined) return Promise.resolve(false);
  const key = keyOf(sessionRef);
  const held = store.getSnapshot();
  const echo: PendingEcho = {
    text: body,
    seq: Number.MAX_SAFE_INTEGER,
    after: sendFloor(key, held.transcripts.get(key)?.events.at(-1)?.seq ?? 0, held.rowsByKey.get(key)?.snapshot.lastSeq ?? 0),
    attachments: [],
    key: sendKeyFor(key, body, []),
  };
  setEcho(key, echo);
  const inFlight: Promise<void> = afterStop(key)
    .then(() => deliver(sessionRef, daemon, echo))
    .then((result) => {
      store.promptLanded(sessionRef, echo, result.seq);
      store.applySnapshot(sessionRef, result.session);
    })
    .catch((cause: unknown) => {
      if (isTransportFailure(cause) && echoClaimed(echo)) return;
      // Nothing was taken from the box, so a doubted send has nothing to give back (Q3.713 is the box's).
      clearEcho(key, echo);
      toast("error", errorText(cause));
      throw cause;
    })
    .finally(() => {
      if (sendsInFlight.get(key) === inFlight) sendsInFlight.delete(key);
    });
  sendsInFlight.set(key, inFlight);
  return inFlight.then(
    () => true,
    () => false,
  );
}

// Stable identity, so memos over the event window survive each keystroke.
const EMPTY_EVENTS: readonly StoredEvent[] = [];
const EMPTY_COMMANDS: AgentCommandList = { commands: [], dropped: 0 };

function stalled(list: readonly PendingAttachment[]): boolean {
  return list.some((item) => item.state === "failed");
}

// A failed attachment holds Send too: sending would drop the file, and the chip's Retry or Remove is the way out.
function sendable(text: string, list: readonly PendingAttachment[], refused: boolean): boolean {
  return canSend(text, list, refused) && !stalled(list);
}

function clearRefusal(command: string): string {
  return `${command} waits for the agent to finish — stop it, or send it after`;
}

let uploadSeq = 0;

export function Composer({
  sessionRef,
  state,
  onSent,
  revising,
}: {
  sessionRef: SessionRef;
  state: AppState;
  /** Fires on the optimistic half of a send, never for a typed config command. */
  onSent: () => void;
  /** A plan is waiting: the one parked request that does not gate this box, which answers it. */
  revising: boolean;
}): ReactNode {
  const key = keyOf(sessionRef);
  const row = state.rowsByKey.get(key);
  const [text, setText] = useState(() => drafts.get(key) ?? "");
  const [busy, setBusy] = useState(false);
  // The cancel round trip only; reusing `busy` would put Send's spinner over Stop.
  const [stopping, setStopping] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [stage, setStage] = useState<AgentConfigOption | null>(null);
  const [applying, setApplying] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const pendingCaret = useRef<number | null>(null);
  // This instance is not remounted on a session switch, so shared state written after an await must check this.
  const liveKey = useRef(key);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  useSyncExternalStore(subscribeAttachments, attachmentsVersion);
  const attachments = attachmentsFor(key);
  const pictures = attachments.filter((item) => item.state !== "failed" && previewable(item.mimeType, item.size));
  const others = attachments.filter((item) => !pictures.includes(item));
  const tileDrag = useTileDrag(
    pictures.map((item) => ({ id: item.localId, name: item.name })),
    (order) => reorderAttachments(key, order),
  );
  useSyncExternalStore(subscribeEchoes, echoVersion);
  const echo = echoFor(key);
  const slotsFull =
    attachments.filter((item) => item.state !== "failed").length >= MAX_PROMPT_ATTACHMENTS;

  const upload = async (
    daemon: DaemonClient,
    item: { localId: string; file: File; name: string },
    controller: AbortController,
  ): Promise<void> => {
    try {
      const answer = await daemon.uploadFile(
        sessionRef.sessionId,
        item.file,
        item.name,
        (fraction) => updateAttachment(key, item.localId, { progress: fraction }),
        controller.signal,
      );
      updateAttachment(key, item.localId, {
        state: "ready",
        progress: 1,
        uploadId: answer.upload.uploadId,
        name: answer.upload.name,
        cancel: null,
      });
    } catch (cause) {
      if (controller.signal.aborted) return;
      updateAttachment(key, item.localId, {
        state: "failed",
        error: errorText(cause),
        retryable: uploadRetryable(cause),
        cancel: null,
      });
    }
  };

  // A fresh controller: the failed chip's signal is already aborted.
  const retry = (item: PendingAttachment): void => {
    const daemon = store.daemonFor(sessionRef.machineId);
    if (daemon === undefined || item.state !== "failed") return;
    const controller = new AbortController();
    updateAttachment(key, item.localId, {
      state: "uploading",
      progress: 0,
      error: null,
      cancel: () => controller.abort(),
    });
    void upload(daemon, item, controller);
  };

  // Upload on select, sequentially, so a batch does not contend for one tunnel window.
  const attach = (picked: readonly File[]): void => {
    if (picked.length === 0) return;
    const daemon = store.daemonFor(sessionRef.machineId);
    if (daemon === undefined) return;

    const { accepted, refused } = admitFiles(attachmentsFor(key), picked);
    for (const item of refused) {
      toast(
        "error",
        item.reason === "too_large"
          ? `${item.file.name} is larger than ${formatBytes(MAX_UPLOAD_BYTES)}`
          : item.reason === "empty"
            ? `${item.file.name} is empty`
            : `at most ${MAX_PROMPT_ATTACHMENTS} files per message`,
      );
    }
    if (accepted.length === 0) return;

    const stampedAt = Date.now();
    const staged = accepted.map((file: File) => {
      const controller = new AbortController();
      return {
        localId: `a_${uploadSeq++}`,
        file,
        // A pasted screenshot can be nameless, and the daemon refuses an empty name.
        name: pastedName(file.name, file.type, stampedAt),
        size: file.size,
        mimeType: file.type,
        state: "uploading" as const,
        progress: 0,
        uploadId: null,
        error: null,
        retryable: false,
        cancel: () => controller.abort(),
        controller,
      };
    });
    addAttachments(
      key,
      staged.map(({ controller, ...item }) => { void controller; return item; }),
    );

    void (async () => {
      for (const item of staged) await upload(daemon, item, item.controller);
    })();
  };

  useEffect(() => {
    liveKey.current = key;
    setText(drafts.get(key) ?? "");
    setStage(null);
    setDismissed(false);
    setCaret(0);
    setApplying(null);
    setBusy(false);
    // Its only other reset is gated on `onScreen`, so a switch mid-cancel would leave it stuck.
    setStopping(false);
  }, [key]);

  // An effect on `key`, not autoFocus: at lg a session switch does not remount this.
  const composerShows = row !== undefined;
  useEffect(() => {
    const fromKeyboardNav = takeKeyNav();
    const active = document.activeElement;
    if (
      !shouldFocusComposer({
        hasBox: composerShows,
        pointerCoarse: window.matchMedia("(pointer: coarse)").matches,
        // Only focus that would be stolen: Chromium focuses a tapped session row.
        focusHeldElsewhere: focusWorthKeeping(active),
        blocked: row !== undefined && needsHuman(row.snapshot),
        fromKeyboardNav,
      })
    ) {
      return;
    }
    areaRef.current?.focus({ preventScroll: true });
    // `row` is not a dependency: the store replaces it every poll, which would refocus the box.
  }, [key, composerShows]);

  // Layout effect so the height is set before paint; `visualViewport` because a soft keyboard does not shrink `vh`. Q3.422.
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (area === null) return;
    fitToContent(area);
  }, [text]);

  // The cap moves without the text; only the visual viewport fires for the soft keyboard.
  useEffect(() => {
    const refit = (): void => {
      const area = areaRef.current;
      if (area !== null) fitToContent(area);
    };
    window.addEventListener("resize", refit);
    window.visualViewport?.addEventListener("resize", refit);
    return () => {
      window.removeEventListener("resize", refit);
      window.visualViewport?.removeEventListener("resize", refit);
    };
  }, []);

  const transcript = state.transcripts.get(key);

  // Keyed on the revision: claude republishes its commands mid-session.
  const revision = row?.snapshot.commandsRevision;
  useEffect(() => {
    store.ensureCommands(sessionRef, revision);
  }, [sessionRef.machineId, sessionRef.sessionId, revision]);

  useLayoutEffect(() => {
    const at = pendingCaret.current;
    if (at === null) return;
    pendingCaret.current = null;
    areaRef.current?.setSelectionRange(at, at);
    setCaret(at);
  }, [text]);

  const events = transcript?.events ?? EMPTY_EVENTS;
  const commandList = state.commands.get(key) ?? EMPTY_COMMANDS;
  const commands = commandList.commands;
  const agentConfig = row?.snapshot.agentConfig;

  // These deps change on every poll and streamed event, so nothing may key a reset on their identity.
  const prose = useMemo(() => configProse(events), [events]);
  const entries = useMemo(
    () => buildCommands(commands, agentConfig, prose, row?.snapshot.agent),
    [commands, agentConfig, prose, row?.snapshot.agent],
  );
  const query = dismissed ? null : slashQuery(text, caret);
  const matches = useMemo(
    () => (query === null ? [] : filterCommands(entries, query.query)),
    [entries, query?.query],
  );
  // From `row`: `session` is bound below the early return.
  const turnRunning = row !== undefined && turnInFlight(row.snapshot);
  const choices = useMemo(
    () => (stage === null ? null : configChoices(stage, prose.get(stage.id), turnRunning)),
    [stage, prose, turnRunning],
  );

  const rows: readonly unknown[] = choices ?? matches;
  const menuOpen = !dismissed && rows.length > 0 && (stage !== null || query !== null);

  // Exclusive with the `/` menu by construction: a slash draft or a staged control asks no `@` question. Q3.678.
  const mention = dismissed || query !== null || stage !== null ? null : mentionQuery(text, caret);
  useSyncExternalStore(subscribeMentions, mentionsVersion);
  const listing = mentionListingFor(key);
  const mentioned = useMemo(
    () => (mention === null || listing === null ? [] : filterMentions(listing.agents, mention.query)),
    [listing, mention?.query],
  );
  const mentionOpen = mentioned.length > 0;
  // A bare `@` that offers nobody says so, rather than looking like a key that does nothing; a typed name that matches nobody closes.
  const mentionState = mentionStateFor(key);
  const mentionNotice =
    mention === null || mention.query !== "" || mentionOpen
      ? null
      : mentionState === "listed"
        ? "No other session can be reached from here"
        : mentionState === "failed"
          ? "Could not list the sessions here"
          : null;
  const listLength = menuOpen ? rows.length : mentionOpen ? mentioned.length : 0;
  const mentionAsked = mention !== null;
  // Keyed on the daemon's instance too: a daemon that answered 404 is asked again once it has been updated.
  const mentionDaemon = state.machines.find((one) => one.id === sessionRef.machineId)?.health?.instanceId ?? null;
  useEffect(() => {
    if (mentionAsked) ensureMentions(sessionRef, store.daemonFor(sessionRef.machineId), mentionDaemon);
  }, [key, mentionAsked, mentionDaemon]);

  // Reset on the question, never on list identity (which moves every poll), or aiming at `/dontAsk` can land on `/default`.
  useEffect(() => {
    setActive(0);
  }, [query?.query, stage, mention?.start, mention?.query]);

  useEffect(() => {
    setActive((at) => (at < listLength ? at : 0));
  }, [listLength]);

  // Release the caret when a request parks so the card's keys work (not for a plan); above the early returns for hook order.
  const parked = row !== undefined && needsHuman(row.snapshot) && !revising;
  useEffect(() => {
    const box = areaRef.current;
    if (box === null) return;
    if (
      shouldReleaseComposer({
        blocked: parked,
        focused: document.activeElement === box,
        draftEmpty: text.trim().length === 0,
      })
    ) {
      box.blur();
    }
  }, [parked]);

  // A send given back as lost that the log has since shown: its copy leaves the box unless the reader has changed it (Q3.713).
  const arrived = arrivedFor(key);
  useEffect(() => {
    if (arrived === null) return;
    takeArrived(key, arrived);
    const held = drafts.get(key) ?? "";
    // Alone, or ahead of what was typed while it was on its way.
    const left = held === arrived.text ? "" : held.startsWith(`${arrived.text}\n\n`) ? held.slice(arrived.text.length + 2) : held;
    if (left.length === 0) drafts.delete(key);
    else drafts.set(key, left);
    setText(left);
    for (const chip of attachmentsFor(key)) {
      if (chip.uploadId !== null && arrived.attachments.some((file) => file.uploadId === chip.uploadId)) removeAttachment(key, chip.localId);
    }
    toast("ok", "That message did arrive.");
  }, [arrived, key]);

  if (row === undefined) return null;
  const session = row.snapshot;
  // Nothing takes this box off the screen: Send is gated, never the box.

  const blocked = needsHuman(session);
  const working = showsWorking(session);
  const midTurnOk = acceptsMidTurn(session);
  const sessionRefused = revising
    ? false
    : session.status === "stopping" || (!midTurnOk && (blocked || working));
  // The daemon refuses `/clear` while the agent works or waits, turn or not, so it is refused here too (Q2.232).
  const clearRefused = !revising && canCancelTurn(session) && clearsContext(session.agent, text.trim(), commands);
  const sendRefused = sessionRefused || clearRefused;
  const slotSends = sendable(text, attachments, sendRefused);
  // A refusal about the draft keeps a disabled Send rather than putting Stop under a thumb aimed at Send.
  const draftAnswerable = !sessionRefused && !slotSends && (text.trim().length > 0 || attachments.length > 0);
  // A message on its way is work from the moment it leaves the box, however long the daemon takes to bring an agent up (Q3.700).
  const stoppable = (canCancelTurn(session) || echo !== null) && !revising && !slotSends && !draftAnswerable;
  // Computed once, so the drawn line and Send's label cannot disagree.
  const sendRefusal = sendRefused
    ? session.status === "stopping"
      ? "This session is stopping — it cannot take a message"
      : clearRefused
        ? clearRefusal(text.trim())
        : "Wait for the agent — this machine's daemon cannot take a message yet"
    : stalled(attachments)
      ? "An attachment did not upload — retry it or remove it"
      : null;
  const pendingCancel = cancelInFlight(session);
  // The spinner only where Stop is not offered: a draft typed meanwhile, a plan being answered, a typed control applying.
  const occupant = slotOccupant({ sending: busy && !stoppable, stopping: stopping || pendingCancel, sends: slotSends, stoppable });
  // The refusal line is about Send, so it shows only while Send holds the slot.
  const sendDrawn = occupant === "send";

  const reconnecting = waitingForDaemon(session) || resumeStalled(session);

  const update = (next: string): void => {
    setText(next);
    if (next.length === 0) drafts.delete(key);
    else drafts.set(key, next);
  };

  // Ask only after an await: `liveKey` is written from an effect.
  const onScreen = (): boolean => liveKey.current === key;

  const closeMenu = (): void => {
    setStage(null);
    setDismissed(true);
  };

  const applyValue = (option: AgentConfigOption, value: string, onDone?: (ok: boolean) => void): void => {
    if (choiceRefusal(option, value, turnRunning) !== null) {
      onDone?.(false);
      return;
    }
    setApplying(value);
    void applyConfigChange(sessionRef, option.id, value).then((ok) => {
      const present = onScreen();
      if (present) setApplying(null);
      onDone?.(ok);
      if (ok && present) closeMenu();
    });
  };

  const choose = (index: number): void => {
    if (query === null) return;
    const entry = matches[index];
    if (entry === undefined) return;
    const next = completion(text, query, entry);

    if (entry.option !== null && entry.value !== null) {
      // Rewrite the draft only if the daemon agreed, so a refusal leaves the token to retry from.
      applyValue(entry.option, entry.value, (ok) => {
        if (!ok) return;
        if (onScreen()) {
          update(next.text);
          pendingCaret.current = next.caret;
        } else if (next.text.length === 0) drafts.delete(key);
        else drafts.set(key, next.text);
      });
      return;
    }

    update(next.text);
    pendingCaret.current = next.caret;
    setStage(entry.kind === "config" ? entry.option : null);
  };

  const chooseValue = (index: number): void => {
    const value = choices?.[index]?.value;
    if (stage === null || value === undefined) return;
    applyValue(stage, value);
  };

  // Synchronous, so it needs no `onScreen`; the text is sent as typed and the daemon resolves the name.
  const chooseMention = (index: number): void => {
    const target = mentioned[index];
    if (mention === null || target === undefined) return;
    const next = mentionCompletion(text, mention, target.name);
    if (next.text === text) {
      // The caret effect runs on a text change, and there is none.
      areaRef.current?.setSelectionRange(next.caret, next.caret);
      setCaret(next.caret);
      return;
    }
    update(next.text);
    pendingCaret.current = next.caret;
  };

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    const daemon = store.daemonFor(sessionRef.machineId);
    if (busy || daemon === undefined) return;
    if (!sendable(text, attachments, sendRefused)) return;

    // A typed control applies like a chosen one instead of reaching the agent as a prompt.
    const typed = typedConfigCommand(text, entries);
    if (typed !== null) {
      const { entry, option, rest } = typed;
      if (entry.value === null) {
        // Clear `dismissed` too: pressing Send already dismissed the menu, leaving a stage nothing draws.
        update(`/${entry.name}`);
        setStage(option);
        setDismissed(false);
        return;
      }
      // Send only if the daemon agreed: a prompt written for plan mode must not run in the previous mode.
      setBusy(true);
      applyValue(option, entry.value, (ok) => {
        if (onScreen()) setBusy(false);
        if (!ok) return;
        if (onScreen()) update(rest);
        else if (rest.length === 0) drafts.delete(key);
        else drafts.set(key, rest);
        if (sendable(rest, attachmentsFor(key), sendRefused)) send(rest, true);
      });
      return;
    }

    send(sentText(text), false);
  };

  // `late`: whether the caller awaited since the gesture, so it knows whether to ask `onScreen`.
  const send = (body: string, late: boolean): void => {
    const daemon = store.daemonFor(sessionRef.machineId);
    if (daemon === undefined) return;

    // Read live: a late caller may have gained a chip since this render, and the live list is cleared below.
    const sent = [...attachmentsFor(key)];
    const { ids: sending } = sendableAttachments(sent);
    const held = store.getSnapshot();
    const echo: PendingEcho = {
      text: body,
      seq: Number.MAX_SAFE_INTEGER,
      after: sendFloor(key, held.transcripts.get(key)?.events.at(-1)?.seq ?? 0, held.rowsByKey.get(key)?.snapshot.lastSeq ?? 0),
      attachments: echoAttachments(sent),
      key: sendKeyFor(key, body, echoAttachments(sent)),
    };
    setEcho(key, echo);
    if (!late || onScreen()) {
      setBusy(true);
      update("");
      onSent();
    } else {
      drafts.delete(key);
    }
    forgetAttachments(key);
    // Before a plan, cancel first, turn or not: the daemon dismisses the parked plan either way (Q2.232).
    const settled = revising
      ? daemon.cancelTurn(sessionRef.sessionId).then((result) => {
          store.applySnapshot(sessionRef, result.session);
        })
      : afterStop(key);

    const flight: Promise<void> = settled
      .then(() => deliver(sessionRef, daemon, echo, sending))
      .then((result) => {
        // `promptLanded` also settles the echo, since the prompt event often beats this answer.
        store.promptLanded(sessionRef, echo, result.seq);
        store.applySnapshot(sessionRef, result.session);
        // Taken by the task as a comment that went elsewhere or waits: nothing in this conversation says where it is.
        if (result.taskComment !== undefined && !result.taskComment.here) toast("ok", `Added to the task as a comment. It is in ${result.taskComment.columnTitle} now.`);
      })
      .catch((cause: unknown) => {
        // Its prompt event is already in the conversation: the answer was lost, the message was not.
        if (isTransportFailure(cause) && echoClaimed(echo)) return;
        // Restore the chips with the text: the uploads are still valid.
        clearEcho(key, echo);
        // A dead link says nothing about whether it arrived: if its prompt event turns up, the copy given back here is taken back (Q3.713).
        if (isTransportFailure(cause)) doubtSend(key, echo);
        // Ahead of whatever was typed while it was on its way, which is nobody's to erase.
        const back = [body, drafts.get(key) ?? ""].filter((part) => part.length > 0).join("\n\n");
        if (onScreen()) {
          update(back);
        } else if (back.length === 0) {
          drafts.delete(key);
        } else {
          drafts.set(key, back);
        }
        restoreAttachments(key, sent);
        // Every refusal toasts: the box is unconditional and `onAuthFailure` no longer ends the session.
        toast("error", errorText(cause));
      })
      .finally(() => {
        if (sendsInFlight.get(key) === flight) sendsInFlight.delete(key);
        if (onScreen()) setBusy(false);
      });
    sendsInFlight.set(key, flight);
  };

  // Nothing optimistic: the pending state comes only from the daemon's snapshot.
  const cancelTurn = (): void => {
    const daemon = store.daemonFor(sessionRef.machineId);
    if (daemon === undefined || stopping) return;
    setStopping(true);
    // A message still on its way is stopped once the daemon has it; one it refused leaves nothing to stop (Q3.700).
    const landing = sendsInFlight.get(key);
    const stop: Promise<void> = (landing ?? Promise.resolve())
      .then(async () => {
        const now = store.getSnapshot().rowsByKey.get(key)?.snapshot;
        if (landing !== undefined && (now === undefined || !canCancelTurn(now))) return;
        const result = await daemon.cancelTurn(sessionRef.sessionId);
        store.applySnapshot(sessionRef, result.session);
      })
      .catch((cause: unknown) => {
        toast("error", errorText(cause));
      })
      .finally(() => {
        if (stopsInFlight.get(key) === stop) stopsInFlight.delete(key);
        if (onScreen()) setStopping(false);
      });
    stopsInFlight.set(key, stop);
  };

  return (
    <div
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={(event) => {
        const files = [...event.dataTransfer.files];
        setDragging(false);
        if (files.length === 0) return;
        event.preventDefault();
        attach(files);
      }}
      className="pb-safe sticky bottom-0 bg-surface pt-1.5"
    >
      {/* `pb-2` here: beside the unlayered `.pb-safe` it would lose. */}
      <div className={`${COLUMN} px-4 pb-2`}>
      {/* The box is the form, so every hand-rolled button under it needs an explicit type; never overflow-hidden (menus open above it). */}
      <form
        onSubmit={submit}
        className={`relative rounded-xl border border-edge-strong px-1.5 pt-1 pb-1.5 ${
          dragging ? "bg-raised ring-1 ring-edge-strong ring-inset" : "bg-surface"
        }`}
      >
      {/* A picture is a tile that opens the viewer, as it will in the conversation (Q3.752); a failed one is a chip, with its reason and Retry. */}
      {/* Dragged into the order they are sent in (Q3.756); the carried tile is never transitioned, its neighbours slide. */}
      {pictures.length > 0 && (
        <ul ref={tileDrag.listRef} className="flex flex-wrap gap-2 pt-1 pb-2">
          {pictures.map((item, index) => {
            const shift = tileDrag.shiftFor(index);
            const lifted = tileDrag.dragging === item.localId;
            return (
              <li
                key={item.localId}
                {...tileDrag.bind(item.localId, index)}
                style={shift === null ? undefined : { transform: `translate(${String(shift.x)}px, ${String(shift.y)}px)` }}
                className={`relative rounded-lg ${tileDrag.sliding && !lifted ? "slides" : ""} ${lifted ? "z-10 shadow-lg" : ""}`}
              >
                <PendingPicture item={item} shortcuts={pictures.length > 1 ? TILE_SHORTCUTS : undefined} />
                {item.state === "uploading" && (
                  <div aria-hidden={true} className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-surface/70 text-2xs text-muted">
                    <Spinner />
                    {item.progress > 0 && `${Math.round(item.progress * 100)}%`}
                  </div>
                )}
                {/* A wrapper places it: the button's own `relative` would win over an `absolute` beside it. A press on it never carries the tile. */}
                <span data-tile-keep="" className="absolute top-1 right-1">
                  <IconButton icon={X} label={`Remove ${item.name}`} tone="plain" size="sm" onClick={() => removeAttachment(key, item.localId)} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {tileDrag.announcement}
      </p>
      {/* Row gap 12px so the grown tap targets of wrapped chips do not overlap. */}
      {others.length > 0 && (
        <ul className="flex flex-wrap gap-x-1.5 gap-y-3 pb-2">
          {others.map((item) => (
            <li
              key={item.localId}
              className={`flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-2xs ${
                item.state === "failed" ? "border-danger/50 bg-danger/5" : "border-transparent bg-raised"
              }`}
            >
              {/* Retry leads the chip, away from Remove, so their grown targets cannot overlap; only where a retry can succeed. */}
              {item.state === "uploading" ? (
                <Spinner />
              ) : item.state === "failed" && item.retryable ? (
                <IconButton
                  icon={RefreshCw}
                  label={`Upload ${item.name} again`}
                  size="sm"
                  disabled={slotsFull}
                  onClick={() => retry(item)}
                />
              ) : (
                <Paperclip size={11} className="shrink-0 text-faint" />
              )}
              <span className="min-w-0 truncate font-mono">{item.name}</span>
              <span className="shrink-0 text-faint">
                {item.state === "uploading"
                  ? item.progress > 0
                    ? `${Math.round(item.progress * 100)}%`
                    : "sending…"
                  : item.state === "failed"
                    ? (item.error ?? "failed")
                    : formatBytes(item.size)}
              </span>
              <IconButton
                icon={X}
                label={`Remove ${item.name}`}
                size="sm"
                onClick={() => removeAttachment(key, item.localId)}
              />
            </li>
          ))}
        </ul>
      )}

        <input
          ref={fileInput}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            attach([...(event.currentTarget.files ?? [])]);
            // Cleared so picking the same file twice in a row fires `change`
            // again — otherwise the second attempt does nothing, silently.
            event.currentTarget.value = "";
          }}
        />
        {menuOpen && (
          <CommandMenu
            entries={matches}
            choices={choices}
            active={active}
            stage={stage}
            busy={applying}
            dropped={commandList.dropped}
            anchorRef={areaRef}
            onHover={setActive}
            onChoose={choose}
            onChooseValue={chooseValue}
            onDismiss={closeMenu}
          />
        )}
        {(mentionOpen || mentionNotice !== null) && (
          <MentionMenu
            rows={mentioned}
            notice={mentionNotice}
            unreachable={listing?.unreachable.map((one) => one.machine) ?? []}
            active={active}
            anchorRef={areaRef}
            onHover={setActive}
            onChoose={chooseMention}
            onDismiss={closeMenu}
          />
        )}
        <textarea
          ref={areaRef}
          {...VERBATIM_FIELD}
          value={text}
          onChange={(event) => {
            update(event.target.value);
            setCaret(event.target.selectionStart ?? event.target.value.length);
            setDismissed(false);
            setStage(null);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
          // Only when there are files: a text paste must fall through untouched.
          onPaste={(event) => {
            const files = [...(event.clipboardData?.files ?? [])];
            if (files.length === 0 || pasteIsText(files, event.clipboardData.getData("text/plain"), event.clipboardData.getData("text/html"))) return;
            event.preventDefault();
            attach(files);
          }}
          onKeyDown={(event) => {
            // The notice is a menu with no rows, so Escape is its too; widening menuOpen instead would make Enter choose from nothing.
            if (event.key === "Escape" && mentionNotice !== null && !composing({ key: event.key, isComposing: event.nativeEvent.isComposing, keyCode: event.keyCode })) {
              event.preventDefault();
              event.stopPropagation();
              closeMenu();
              return;
            }
            // React does not forward `isComposing`; the pointer is read per keystroke so an attached keyboard is seen.
            const action = composerKey(
              { ...event, isComposing: event.nativeEvent.isComposing },
              menuOpen || mentionOpen,
              !window.matchMedia("(pointer: coarse)").matches,
            );
            if (action === null) return;
            event.preventDefault();
            if (action === "send") submit();
            else if (action === "next") setActive((at) => (at + 1) % listLength);
            else if (action === "prev") setActive((at) => (at - 1 + listLength) % listLength);
            else if (action === "choose") {
              if (mentionOpen) chooseMention(active);
              else if (stage === null) choose(active);
              else chooseValue(active);
            } else {
              // `useKeyboard` blurs on a window Escape, which would also close the soft keyboard.
              event.stopPropagation();
              closeMenu();
            }
          }}
          rows={1}
          enterKeyHint="enter"
          placeholder={composerPlaceholder({
            blocked,
            reconnecting: busy && reconnecting,
            working: working || echo !== null,
            revising,
            hasCommands: entries.length > 0,
          })}
          aria-label="Message"
          role="combobox"
          // `combobox` on a textarea drops the multiline semantics, so they are restored explicitly.
          aria-multiline={true}
          aria-autocomplete="list"
          aria-expanded={menuOpen || mentionOpen}
          aria-controls={menuOpen ? "composer-command-menu" : mentionOpen ? "composer-mention-menu" : undefined}
          aria-activedescendant={
            menuOpen ? `composer-command-${active}` : mentionOpen ? `composer-mention-${active}` : undefined
          }
          // `no-focus-ring`: the unlayered focus-visible rule beats any layered outline utility, and a textarea matches it on every tap.
          className="no-focus-ring block min-h-11 w-full resize-none overflow-hidden bg-transparent px-2 py-2.5 text-sm outline-none"
        />

      {sendDrawn && clearRefused && <p className="px-2 pt-1 text-2xs text-muted">{sendRefusal}</p>}

      <div className="mt-1.5 flex items-center gap-2 sm:gap-3">
        <IconButton
          icon={Paperclip}
          label="Attach a file"
          tone="ghost"
          size="chip"
          // ACP requires every agent to support `resource_link`.
          disabled={slotsFull}
          onClick={() => fileInput.current?.click()}
        />
        <AgentConfigBar
          sessionRef={sessionRef}
          controls={drawnControls(session, row?.heldConfig)}
          events={transcript?.events ?? EMPTY_EVENTS}
          turnRunning={turnRunning}
          disabled={busy}
        />
        {/* `ml-auto` keeps Send at the end when no config bar renders. */}
        <div className="ml-auto flex shrink-0 items-center pl-1">
          <SendSlot
            occupant={occupant}
            scope={key}
            sendLabel={sendRefusal ?? "Send"}
            sendEnabled={slotSends}
            onStop={cancelTurn}
            box={areaRef}
          />
        </div>
      </div>
      </form>
      </div>
    </div>
  );
}

/** A picture not yet sent, drawn from the file itself; once uploaded it is cached under the key the conversation reads it by. */
function PendingPicture({ item, shortcuts }: { item: PendingAttachment; shortcuts: string | undefined }): ReactNode {
  const fetcher = useCallback((): Promise<Blob> => Promise.resolve(item.file), [item.file]);
  return (
    <ImagePreview
      look="tile"
      shortcuts={shortcuts}
      cacheKey={item.uploadId === null ? `local:${item.localId}` : `u:${item.uploadId}`}
      fetcher={fetcher}
      name={item.name}
      bytes={item.size}
    />
  );
}
