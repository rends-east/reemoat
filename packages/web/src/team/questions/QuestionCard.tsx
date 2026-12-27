import { Button as KitButton, Dot, Grow, Inline, Stack, Text } from "@reemoat/ui";
import { useAsking } from "./asking";
import { Circle, CircleCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FIELD, Icon } from "../../ui/bits";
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
  useAsking(answer === null && may);
  const send = async (): Promise<void> => {
    if (busy || chosen.length === 0) return;
    setBusy(true);
    await onAnswer(chosen, text.trim());
    setBusy(false);
  };
  return (
    <fieldset className="mt-1 rounded-lg bg-(--field) px-3 py-3" disabled={busy}>
      <Inline gap="xs" align="start">
        <Grow>
  <Text as="p" weight={500} wrap>{asked.question}</Text>
        </Grow>
        {answer === null && may && (
          <span className="inline-flex h-[var(--text-sm--line-height)] shrink-0 items-center">
            <Dot tone="mark" />
          </span>
        )}
      </Inline>
      {asked.note !== null && <p className="mt-0.5 text-xs text-muted wrap-anywhere">{asked.note}</p>}
      <div role="group" aria-label={asked.multiple ? "Choose one or more" : "Choose one"} className="mt-2 divide-y divide-edge">
        {asked.options.map((option) => {
          const on = (answer?.choices ?? chosen).includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={on}
              disabled={answer !== null || !may}
              onClick={() => setChosen(pick(chosen, option, asked.multiple))}
              className={`tap flex min-h-11 w-full items-center gap-2 text-left text-sm wrap-anywhere hover:bg-fill disabled:opacity-60 ${on ? "font-medium" : ""}`}
            >
              <Text tone={on ? "fg" : "faint"}><Icon as={on ? CircleCheck : Circle} size={20} /></Text>
              <span className="min-w-0 flex-1">{option}</span>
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
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Stack gap="xs">
          <input value={text} maxLength={2000} onChange={(event) => setText(event.target.value)} aria-label="Add something" placeholder="Add something (optional)" className={`w-full ${FIELD} min-w-0`} />
            <KitButton wide kind="primary" type="submit" disabled={chosen.length === 0}>Answer</KitButton>
          </Stack>
        </form>
      )}
    </fieldset>
  );
}
