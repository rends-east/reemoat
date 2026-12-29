import { Button, Input, Text } from "@reemoat/ui";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { refProblem } from "../git/model";

/** A repository's starting branch: words until pressed, then a field. `live` tells every stroke, else it is told on leaving. */
export function BranchPick({ repo, value, live = false, onChange }: { repo: string; value: string | null; live?: boolean; onChange: (next: string | null) => void }): ReactNode {
  const [typed, setTyped] = useState<string | null>(null);
  const bad = typed === null || typed.trim() === "" ? null : refProblem(typed.trim());
  const done = (): void => {
    if (typed === null || bad !== null) return;
    const next = typed.trim() || null;
    if (!live && next !== value) onChange(next);
    setTyped(null);
  };
  const keys = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter") return done();
    if (live) onChange(value);
    setTyped(null);
  };
  if (typed === null) {
    return (
      <Button size="sm" kind="quiet" label={`Branch of ${repo}: ${value ?? "default branch"}`} title={value ?? "Default branch"} onClick={() => setTyped(value ?? "")}>
        <span className="block max-w-28 truncate">{value ?? "Default branch"}</span>
      </Button>
    );
  }
  return (
    <div className="w-36 min-w-0">
      <Input
        verbatim
        size="sm"
        autoFocus
        label={`Branch of ${repo}`}
        placeholder="Branch, tag, commit"
        value={typed}
        invalid={bad !== null}
        onChange={(next) => {
          setTyped(next);
          if (live) onChange(next.trim() || null);
        }}
        onKeyDown={keys}
        onBlur={done}
      />
      {bad !== null && <Text role="small" tone="danger" as="p">{bad}</Text>}
    </div>
  );
}
