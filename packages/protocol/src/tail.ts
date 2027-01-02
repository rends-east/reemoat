export function withoutTail(text: string, char: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === char) end -= 1;
  return text.slice(0, end);
}

export function withoutEnds(text: string, char: string): string {
  let start = 0;
  while (start < text.length && text[start] === char) start += 1;
  return withoutTail(text.slice(start), char);
}
