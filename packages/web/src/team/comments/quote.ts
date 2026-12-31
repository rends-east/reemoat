let taker: ((text: string) => void) | null = null;

export function takeQuotes(take: (text: string) => void): () => void {
  taker = take;
  return () => {
    if (taker === take) taker = null;
  };
}

export const quoteIntoReply = (text: string): void => taker?.(text);
