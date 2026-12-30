/** What a person picked on a question, and what a closed one reads as. */
import type { AskedAnswer, AskedItem, Question } from "@reemoat/protocol";

/** `other` is null while that row is off. */
export interface Picked {
  optionIds: string[];
  other: string | null;
}

export interface AskedDraft {
  /** The item shown. */
  at: number;
  items: Readonly<Record<string, Picked>>;
  note: string;
}

export interface AnswerBody {
  answers: { questionId: string; optionIds: string[]; other: string | null }[];
  note: string | null;
}

export const NOTHING: Picked = { optionIds: [], other: null };
export const EMPTY_ASKED: AskedDraft = { at: 0, items: {}, note: "" };

/** Choosing again clears; where one is taken, an option and words of one's own put each other away. */
export function pick(held: Picked, optionId: string, type: AskedItem["type"]): Picked {
  const on = held.optionIds.includes(optionId);
  if (type === "single") return { optionIds: on ? [] : [optionId], other: null };
  return { optionIds: on ? held.optionIds.filter((one) => one !== optionId) : [...held.optionIds, optionId], other: held.other };
}

export function pickOther(held: Picked, type: AskedItem["type"]): Picked {
  if (held.other !== null) return { optionIds: held.optionIds, other: null };
  return { optionIds: type === "single" ? [] : held.optionIds, other: "" };
}

export function answersOf(items: readonly AskedItem[], draft: AskedDraft): AnswerBody["answers"] {
  return items.flatMap((item) => {
    const held = draft.items[item.id] ?? NOTHING;
    const other = held.other?.trim() || null;
    const optionIds = item.options.flatMap((one) => (held.optionIds.includes(one.id) ? [one.id] : []));
    return optionIds.length === 0 && other === null ? [] : [{ questionId: item.id, optionIds, other }];
  });
}

export const bodyOf = (items: readonly AskedItem[], draft: AskedDraft): AnswerBody => ({ answers: answersOf(items, draft), note: draft.note.trim() || null });

/** Nothing picked and nothing noted: there is nothing to send. */
export const given = (body: AnswerBody): boolean => body.answers.length > 0 || body.note !== null;

/** What was chosen for one item, or null where it was left. */
export function chosenWords(item: AskedItem, answer: AskedAnswer | null): string | null {
  const held = answer?.answers.find((one) => one.questionId === item.id);
  if (held === undefined) return null;
  const words = [...item.options.flatMap((one) => (held.optionIds.includes(one.id) ? [one.label] : [])), ...(held.other === null ? [] : [`“${held.other}”`])].join(", ");
  return words === "" ? null : words;
}

export function closedWords(asked: Question, who: (userId: string) => string, when: (at: number) => string, agent: (agentId: string) => string = who): string {
  if (asked.closed) return `${agent(asked.closed.by)} ${asked.closed.replacedBy === undefined ? "closed it" : "asked again"} · ${when(asked.closed.at)}`;
  return asked.answer === null ? "Dismissed" : `${who(asked.answer.by)} answered · ${when(asked.answer.at)}`;
}

/** The line a folded thread or a pin shows for a question. */
export const askedLine = (asked: Question): string => asked.text ?? asked.items[0]?.title ?? "";
