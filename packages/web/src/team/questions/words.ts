/** A question and its answer in words. */
import type { Question } from "../types";

export const answeredWords = (answer: NonNullable<Question["answer"]>, who: string): string => `${who} answered: ${answer.choices.join(", ")}`;

export function pick(chosen: readonly string[], option: string, multiple: boolean): string[] {
  if (chosen.includes(option)) return chosen.filter((one) => one !== option);
  return multiple ? [...chosen, option] : [option];
}
