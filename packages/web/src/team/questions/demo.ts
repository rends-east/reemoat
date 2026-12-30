/** The demo's own rules of answering, refusals too, read by the same words as the server's. */
import { readAnswer, written, type AskedItem, type Question } from "@reemoat/protocol";
import { ApiError } from "../../http";
import type { AnswerBody } from "./words";

export const asked = (agentId: string, items: AskedItem[], text: string | null = null): Question => ({ text, items, agentId, state: "open", answer: null, dismissed: null, closed: null });

export const item = (id: string, title: string, labels: readonly (string | [label: string, description: string | null, recommended?: boolean])[], more: Partial<AskedItem> = {}): AskedItem => ({
  id,
  type: "single",
  title,
  description: null,
  allowOther: true,
  options: labels.map((one, at) => {
    const [label, description, recommended] = typeof one === "string" ? [one, null] : one;
    return { id: `o${at + 1}`, label, description, recommended: recommended === true };
  }),
  ...more,
});

function open(held: Question | undefined): Question {
  if (held === undefined) throw new ApiError(404, "not_found", "not found");
  if (held.state === "answered") throw new ApiError(409, "already_answered", "that question is already answered");
  if (held.state === "dismissed") throw new ApiError(409, "already_dismissed", "that question was dismissed");
  if (held.state === "closed") throw new ApiError(409, "already_closed", "that question is closed");
  return held;
}

/** The question as it is after the answer, without the reply's id, and the reply's words. */
export function demoAnswer(held: Question | undefined, body: AnswerBody, me: string): { question: Question; reply: string } {
  const question = open(held);
  const read = readAnswer(question.items, { ...body });
  if (typeof read === "string") throw new ApiError(400, "invalid_request", read);
  return { question: { ...question, state: "answered", answer: { by: me, at: Date.now(), ...read } }, reply: written(question.items, read.answers, read.note) };
}

export const demoDismiss = (held: Question | undefined, me: string): Question => ({ ...open(held), state: "dismissed", dismissed: { by: me, at: Date.now() } });

export const reopened = (held: Question): Question => ({ ...held, state: "open", answer: null });
