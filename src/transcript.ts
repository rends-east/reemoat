export interface TranscriptRead {
  chunk: string;
  gap: boolean;
}

export function readFrom(buffer: string, dropped: number, since: number): TranscriptRead {
  const from = Math.max(since, dropped);
  return { chunk: buffer.slice(from - dropped), gap: since < dropped };
}
