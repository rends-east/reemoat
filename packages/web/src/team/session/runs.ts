import { commandRefusal, type CommandRefusal } from "@reemoat/protocol";
import { ApiError } from "../../http.js";
import { REFUSAL_SENTENCES } from "../../runs.js";
import type { RunsAvailable } from "../../wire.js";

const REFUSED: Record<string, string> = {
  runs_off: "Running commands is switched off on this machine.",
  command_not_in_message: "This command is not in what the agent wrote in that message, so it was not run.",
  message_still_streaming: "The agent is still writing that message. Run it when it has finished.",
  run_limit: "As many commands as the machine allows are already running. Stop one, or wait for it to end.",
  no_pty: "This machine cannot open a terminal, so it cannot run commands.",
};

/** A refused start in words; an answer that never came leaves it open whether the command started. */
export function runRefusal(error: unknown, command: string): Error {
  if (!ApiError.isApiError(error)) return new Error("The answer was lost, so the command may or may not have started.");
  const words = REFUSED[error.code];
  if (words !== undefined) return new Error(words);
  if (error.code === "run_failed") return new Error(`The command could not be started: ${error.message}`);
  if (error.code === "command_refused") {
    const reason: CommandRefusal | null = commandRefusal(command);
    return new Error(reason === null ? "The machine will not run this command as it is drawn." : REFUSAL_SENTENCES[reason]);
  }
  return new Error(error.message);
}

export function runsOffWords(runs: RunsAvailable): string | null {
  if (runs.available || runs.reason === null) return null;
  return runs.reason === "no_pty" ? REFUSED["no_pty"]! : REFUSED["runs_off"]!;
}
