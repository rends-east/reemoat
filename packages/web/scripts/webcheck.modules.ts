import type { StoredEvent, SystemInfo } from "../src/wire.js";

import "./webcheck.env.js";

export type { StoredEvent, SystemInfo };

export const { formatLocation, hasInput, optionLabel, permissionButtons, permissionContext, permissionHeadline, readInput, truncationNotice } = await import("../src/permission.js");
export const { changeCounts, diffLines } = await import("../src/diff.js");
export const { } = await import("../src/paths.js");
export const { openableHref } = await import("../src/ui/links.js");
export const { canCancelTurn, cancelInFlight, isTerminal, needsHuman, showsWorking, workingUnprompted } = await import("../src/wire.js");
export const { TRANSCRIPT_SILENT, buildTail, mergeUpdates, placeNodes, resolveTool, permissionDecisions, refused, restatesInput, runSummary, foldRuns, SUMMARY_CHARS, sameNode, showsInTranscript, stripFence, supersedes, toolSummary, stillRunning, isDelegation, MAX_CHILDREN } = await import("../src/ui/tail.js");
export const { focusWorthKeeping, sentText, VERBATIM_FIELD } = await import("../src/ui/composing.js");
export const { hugWidth } = await import("../src/ui/hug.js");
