/** How the task page's keys reach its main composer, which keeps its own draft. */
let taker: ((text: string) => void) | null = null;

export function takeQuotes(take: (text: string) => void): () => void {
  taker = take;
  return () => {
    if (taker === take) taker = null;
  };
}

export const quoteIntoReply = (text: string): void => taker?.(text);
