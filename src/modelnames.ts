export function choiceNamed(choices: readonly { value: string; name: string }[], wanted: string): string | null {
  const lower = wanted.toLowerCase();
  const found = choices.find((one) => one.value === wanted) ?? choices.find((one) => one.value.toLowerCase() === lower || one.name.toLowerCase() === lower);
  return found?.value ?? null;
}

const WIDE_CONTEXT = /\[1m\]|-1m$/i;

export function resolvedRow(choices: readonly { value: string; resolved?: string }[], wanted: string): string | null {
  const rows = choices.filter((one) => one.resolved === wanted && (WIDE_CONTEXT.test(wanted) || !WIDE_CONTEXT.test(one.value)));
  return (rows.find((one) => one.value !== "default") ?? rows[0])?.value ?? null;
}

export function modelNamed(choices: readonly { value: string; name: string; resolved?: string }[], wanted: string): string | null {
  const named = choiceNamed(choices, wanted) ?? resolvedRow(choices, wanted);
  if (named !== null) return named;
  const want = wordsOf(wanted);
  const same = (a: string[], b: string[]): boolean => a.length > 0 && a.length === b.length && a.every((word, i) => word === b[i]);
  const fits = (text: string): boolean => {
    const have = wordsOf(text);
    return same(have, want) || same(have, want.slice(1)) || same(have.slice(1), want);
  };
  const lower = wanted.toLowerCase();
  const found =
    choices.find((one) => fits(one.value) || fits(one.name)) ??
    choices.find((one) => one.value.toLowerCase().includes(lower) || one.name.toLowerCase().includes(lower));
  return found?.value ?? null;
}

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0);
}
