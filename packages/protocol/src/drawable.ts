// A name somebody else chose, as both the daemon and the app draw it beside a code that is compared by eye (Q1.656).

// What nobody sees, sentFileName's set (src/uploads.ts), as the Unicode property that holds it: a variation selector splits a code as unseen as U+200B.
const INVISIBLE = /[\p{Cs}\p{Default_Ignorable_Code_Point}]/gu;

const CROCKFORD = "[0-9A-HJKMNP-TV-Z]";
// Only an ASCII letter or digit holds a group to a word: a dash drawn with a letter of another script joins two as a hyphen does.
const ALNUM = "[0-9A-Za-z]";
const JOINED = "[^0-9A-Za-z]*";

// The shape of what this build draws as an approval code or a key fingerprint, however its groups are joined (Q1.656).
const CODE_SHAPED = new RegExp(
  `(?<!${ALNUM})(?:${CROCKFORD}{5}${JOINED}${CROCKFORD}{5}|${CROCKFORD}{4}(?:${JOINED}${CROCKFORD}{4}){3})(?!${ALNUM})`,
  "giu",
);

/** Written as a code is drawn, in capitals, or grouped with a digit in it: "Steve Adams" and "server2024" are names and stay. */
function readsAsCode(token: string): boolean {
  return !/[a-z]/.test(token) || (/[0-9]/.test(token) && /[^0-9A-Za-z]/.test(token));
}

/** A name as it may be drawn beside a code: nothing unseen, nothing shaped like a code, one line, at most max long. */
export function drawable(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  // NFKC first: a code spelled in fullwidth or mathematical letters is the same ten characters.
  let text = value.normalize("NFKC").replace(INVISIBLE, "").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
  text = text.slice(0, max).replace(/[\ud800-\udbff]$/, "");
  // After the cut and to a fixpoint: a cut, or a removal, can leave a code standing where there was none.
  for (;;) {
    const next = text.replace(CODE_SHAPED, (token) => (readsAsCode(token) ? " " : token)).replace(/\s+/g, " ").trim();
    if (next === text) break;
    text = next;
  }
  return text.length === 0 ? null : text;
}
