const INVISIBLE = /[\p{Cs}\p{Default_Ignorable_Code_Point}]/gu;

const CROCKFORD = "[0-9A-HJKMNP-TV-Z]";
const ALNUM = "[0-9A-Za-z]";
const JOINED = "[^0-9A-Za-z]*";

const CODE_SHAPED = new RegExp(
  `(?<!${ALNUM})(?:${CROCKFORD}{5}${JOINED}${CROCKFORD}{5}|${CROCKFORD}{4}(?:${JOINED}${CROCKFORD}{4}){3})(?!${ALNUM})`,
  "giu",
);

function readsAsCode(token: string): boolean {
  return !/[a-z]/.test(token) || (/[0-9]/.test(token) && /[^0-9A-Za-z]/.test(token));
}

export function drawable(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  let text = value.normalize("NFKC").replace(INVISIBLE, "").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
  text = text.slice(0, max).replace(/[\ud800-\udbff]$/, "");
  for (;;) {
    const next = text.replace(CODE_SHAPED, (token) => (readsAsCode(token) ? " " : token)).replace(/\s+/g, " ").trim();
    if (next === text) break;
    text = next;
  }
  return text.length === 0 ? null : text;
}
