/** A barrel for ordering: these ../src bodies evaluate once, here, in this order, and ESM hands each instance to every later importer. */

// Type-only, so erased and never run ahead of the window stub.
import type { StoredEvent, SystemInfo } from "../src/wire.js";

// Imported for its side effect: the window stubs must exist before any ../src module body runs.
import "./webcheck.env.js";

export type { StoredEvent, SystemInfo };

export const { askedQuestion, permissionLayout, essentialContext, formatLocation, hasInput, optionLabel, permissionButtons, permissionContext, permissionHeadline, planControls, detailContext, readInput, truncationNotice, withheldDetail } = await import("../src/permission.js");
export const { changeCounts, diffLines } = await import("../src/diff.js");
export const { sessionLabel } = await import("../src/ui/bits.js");
export const { displayCwd, folderLabel } = await import("../src/paths.js");
export const { openableHref } = await import("../src/ui/links.js");
export const { acceptsMidTurn, canCancelTurn, cancelInFlight, hasLiveAgent, isTerminal, needsHuman, queuedSeqs, showsWorking, workingUnprompted, workStartedAt } = await import("../src/wire.js");
export const { TRANSCRIPT_SILENT, buildTail, mergeUpdates, placeNodes, resolveTool, opensToAnything, permissionDecisions, refused, restatesInput, runSummary, foldRuns, detailWorthDrawing, clipTitle, headlineWorthDrawing, TITLE_CHARS, TITLE_OVERFLOW_MIN, SUMMARY_CHARS, sameNode, showsInTranscript, stoppedSays, stripFence, supersedes, toolSummary, outstandingTasks, agentTasks, streamedSinceTool, stillRunning, isDelegation, MAX_CHILDREN } = await import("../src/ui/tail.js");
export const { composerPlaceholder, focusWorthKeeping, markKeyNav, sentText, shouldFocusComposer, shouldReleaseComposer, takeKeyNav, VERBATIM_FIELD } = await import("../src/ui/composing.js");
export const { hugWidth } = await import("../src/ui/hug.js");
