import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, FIELD, Icon } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import type { Question } from "../types";
import { answeredWords, pick } from "./words";

/** An agent's question with its choices as buttons; the first answer closes it. */
export function QuestionCard({ asked, onAnswer }: { asked: Question; onAnswer: (choices: string[], text: string) => Promise<unknown> }): ReactNode {
  const { state } = useApp();
  const names = useNames();
  const [chosen, setChosen] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const answer = asked.answer;
  const may = rightsOf(state.workspace?.role).write && state.agents.find((one) => one.id === asked.agentId)?.may?.start !== false;
  const send = async (): Promise<void> => {
    if (busy || chosen.length === 0) return;
    setBusy(true);
    await onAnswer(chosen, text.trim());
    setBusy(false);
  };
  return (
    <fieldset className="mt-1 rounded-lg border border-edge-strong px-3 py-2" disabled={busy}>
      <p className="text-sm font-medium wrap-anywhere">{asked.question}</p>
      {asked.note !== null && <p className="mt-0.5 text-xs text-muted wrap-anywhere">{asked.note}</p>}
      <div role="group" aria-label={asked.multiple ? "Choose one or more" : "Choose one"} className="mt-2 flex flex-wrap gap-1.5">
        {asked.options.map((option) => {
          const on = (answer?.choices ?? chosen).includes(option);
          return (
            <button key={option} type="button" aria-pressed={on} disabled={answer !== null || !may} onClick={() => setChosen(pick(chosen, option, asked.multiple))} className={`tap flex min-h-9 max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-left text-xs wrap-anywhere ${on ? "border-edge-strong bg-raised font-medium text-fg" : "border-edge text-muted enabled:hover:bg-raised enabled:hover:text-fg"}`}>
              {on && <Icon as={Check} size={13} />}
              {option}
            </button>
          );
        })}
      </div>
      {answer !== null ? (
        <p role="status" className="mt-2 text-xs text-muted wrap-anywhere">
          {answeredWords(answer, answer.by === state.me?.id ? "You" : names.person(answer.by))}
        </p>
      ) : !may ? (
        <p className="mt-2 text-xs text-muted">Only somebody who may start this agent answers it.</p>
      ) : (
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <input value={text} maxLength={2000} onChange={(event) => setText(event.target.value)} aria-label="Add something" placeholder="Add something (optional)" className={`${FIELD} min-w-0 flex-1 basis-40`} />
          <Button size="sm" type="submit" tone="primary" disabled={chosen.length === 0}>
            Answer
          </Button>
        </form>
      )}
    </fieldset>
  );
}
