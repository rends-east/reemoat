export const EMOJIS = ["👍", "👎", "🎉", "❤️", "🚀", "👀", "😄", "😕"];

export function isEmoji(value: string): boolean {
  return value.length <= 32 && [...new Intl.Segmenter().segment(value)].length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value);
}

export function whoWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
