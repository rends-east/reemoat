import { AnswerDone, AnswerRows, AskedBody, AskedCard, AskedFoot, AskedNote, AskedTabs, AskedText, Input, Stack, Text, TextArea } from "@reemoat/ui";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { QUESTION_LIMITS, type AskedItem, type Question } from "@reemoat/protocol";
import { Markdown } from "../../ui/Markdown";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { ago } from "../parts";
import { mayOnQuestion, useAsking } from "./asking";
import { askedDraft, dropAskedDraft, setAskedDraft, useAskedDraft } from "./drafts";
import { bodyOf, chosenWords, closedWords, given, NOTHING, pick, pickOther, type AnswerBody, type AskedDraft, type Picked } from "./words";

const rowsOf = (item: AskedItem): { id: string; label: string; description: string | null; word?: string }[] =>
  item.options.map((one) => ({ id: one.id, label: one.label, description: one.description, ...(one.recommended && { word: "Recommended" }) }));

const kindWords = (item: AskedItem): string => (item.type === "multiple" ? "Choose one or more" : "Choose one");

function Titled({ item }: { item: AskedItem }): ReactNode {
  return (
    <Stack gap="2xs">
      <Text as="p" weight={600} wrap>{item.title}</Text>
      {item.description !== null && <Text as="p" role="small" tone="muted" wrap>{item.description}</Text>}
    </Stack>
  );
}

export interface QuestionCardProps {
  /** The comment's or the message's. */
  id: string;
  asked: Question;
  /** False where it was refused; the question is then read again. */
  onAnswer: (body: AnswerBody) => Promise<boolean>;
  onDismiss: () => Promise<unknown>;
  /** Somebody else answered or closed it first: the note typed here goes to the reply box. */
  onLost: (note: string) => void;
}

/** The mark is seen this long before the next question takes its place. */
const SEEN_MS = 200;

const atOnce = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
// A touch keyboard has no Shift+Enter, so Enter stays a new line there.
const onTouch = (): boolean => window.matchMedia("(pointer: coarse)").matches;

/** An agent's questions, one item at a time; the first answer closes them. */
export function QuestionCard({ id, asked, onAnswer, onDismiss, onLost }: QuestionCardProps): ReactNode {
  const { state } = useApp();
  const names = useNames();
  const draft = useAskedDraft(id);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const moving = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(moving.current), []);
  const may = mayOnQuestion(state, asked.agentId);
  const live = asked.state === "open";
  useAsking(live && may.answer);

  const wanted = state.focus?.commentId === id;
  useEffect(() => {
    if (wanted) document.querySelector<HTMLElement>(`[data-asked="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }, [wanted, id]);

  useEffect(() => {
    if (live) return;
    const note = askedDraft(id).note.trim();
    if (note !== "" && (asked.closed || (asked.answer !== null && asked.answer.by !== state.me?.id))) onLost(note);
    dropAskedDraft(id);
  }, [live, id]);

  if (!live) {
    const who = (userId: string): string => (userId === state.me?.id ? "You" : names.person(userId));
    return (
      <AnswerDone
        id={id}
        label="Question"
        rows={asked.items.map((item) => ({ id: item.id, title: item.title, chosen: asked.state === "answered" ? (chosenWords(item, asked.answer) ?? "Not answered") : null }))}
        said={closedWords(asked, who, ago, names.agent)}
        open={open}
        onToggle={() => setOpen(!open)}
      >
        {asked.items.map((item) => (
          <Stack key={item.id} gap="2xs">
            {(asked.items.length > 1 || item.description !== null) && <Titled item={item} />}
            <AnswerRows label={item.title} multiple={item.type === "multiple"} rows={rowsOf(item)} chosen={asked.answer?.answers.find((one) => one.questionId === item.id)?.optionIds ?? []} />
          </Stack>
        ))}
      </AnswerDone>
    );
  }

  const intro = asked.text !== null && asked.text !== "" && (
    <div className="text-sm wrap-anywhere">
      <Markdown text={asked.text} finished breaks />
    </div>
  );
  const several = asked.items.length > 1;
  const dismiss = may.dismiss ? { label: several ? "Dismiss all" : "Dismiss question", onPress: () => void onDismiss() } : undefined;

  if (!may.answer) {
    return (
      <AskedCard id={id} label="Question">
        <AskedBody {...(dismiss !== undefined && { dismiss })} head={<AskedText>{intro !== false ? intro : <Titled item={asked.items[0]!} />}</AskedText>}>
          {asked.items.map((item, index) => (
            <Stack key={item.id} gap="xs">
              {(intro !== false || index > 0) && <AskedText><Titled item={item} /></AskedText>}
              <AskedText><AnswerRows label={item.title} multiple={item.type === "multiple"} rows={rowsOf(item)} chosen={[]} /></AskedText>
            </Stack>
          ))}
        </AskedBody>
      </AskedCard>
    );
  }

  const at = Math.min(draft.at, asked.items.length - 1);
  const item = asked.items[at]!;
  const last = at === asked.items.length - 1;
  const held = draft.items[item.id] ?? NOTHING;
  const body = bodyOf(asked.items, draft);
  const ready = given(body);
  const answered = new Set(body.answers.map((one) => one.questionId));

  const write = (next: Partial<AskedDraft>): void => setAskedDraft(id, { ...askedDraft(id), ...next });
  const set = (next: Picked): void => write({ items: { ...askedDraft(id).items, [item.id]: next } });
  const stay = (): void => window.clearTimeout(moving.current);
  // The rows of another item are other elements, so the card takes the focus its row had.
  const go = (next: number): void => {
    stay();
    const from = document.activeElement;
    if (from?.getAttribute("role") !== "tab") from?.closest<HTMLElement>("[data-asked]")?.focus({ preventScroll: true });
    write({ at: next });
  };
  // One choice leads on by itself; taking it back does not.
  const press = (optionId: string): void => {
    stay();
    const next = pick(held, optionId, item.type);
    set(next);
    if (item.type !== "single" || last || !next.optionIds.includes(optionId)) return;
    if (atOnce()) go(at + 1);
    else moving.current = window.setTimeout(() => askedDraft(id).at === at && go(at + 1), SEEN_MS);
  };
  const submit = async (): Promise<void> => {
    if (busy || !ready) return;
    setBusy(true);
    if (await onAnswer(body)) dropAskedDraft(id);
    setBusy(false);
  };
  const advance = (): void => {
    if (last) void submit();
    else go(at + 1);
  };
  const skip = !last && !answered.has(item.id);
  const keys = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    const field = target.tagName === "TEXTAREA" ? "note" : target.tagName === "INPUT" ? "other" : null;
    const command = event.metaKey || event.ctrlKey;
    if (event.key === "Enter") {
      if (event.shiftKey || (field === "note" && !command && onTouch())) return;
      // A button's Enter is its own press.
      if (field === null && target !== event.currentTarget && target.dataset["answer"] === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      if (!command) advance();
      else if (last) void submit();
      return;
    }
    if (field !== null || command || event.altKey || !/^[1-6]$/.test(event.key)) return;
    const option = item.options[Number(event.key) - 1];
    if (option === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    press(option.id);
  };

  const first = intro !== false && at === 0;
  const titled = (
    <AskedText>
      <Titled item={item} />
    </AskedText>
  );

  return (
    <AskedCard id={id} label="Question" onKeys={keys}>
      {several && (
        <AskedTabs
          label="Questions"
          items={asked.items.map((one) => ({ id: one.id, title: one.title, answered: answered.has(one.id) }))}
          at={at}
          onGo={go}
          {...(dismiss !== undefined && { dismiss })}
        />
      )}
      <AskedBody {...(!several && dismiss !== undefined && { dismiss })} head={first ? <AskedText>{intro}</AskedText> : titled}>
        <Stack gap="xs">
          {first && titled}
          <AnswerRows
            key={item.id}
            label={`${kindWords(item)}: ${item.title}`}
            multiple={item.type === "multiple"}
            rows={rowsOf(item)}
            chosen={held.optionIds}
            onPress={press}
            {...(item.allowOther && {
              other: {
                label: "Other",
                on: held.other !== null,
                onPress: () => {
                  stay();
                  set(pickOther(held, item.type));
                },
                field: <Input label="Other" placeholder="Your answer" value={held.other ?? ""} maxLength={QUESTION_LIMITS.other} autoFocus={held.other === ""} onChange={(other) => set({ ...held, other })} />,
              },
            })}
          />
        </Stack>
      </AskedBody>
      <AskedNote>
        <TextArea bare label="Add a note" placeholder="Add a note" rows={1} maxLength={QUESTION_LIMITS.note} value={draft.note} onChange={(note) => write({ note })} />
      </AskedNote>
      <AskedFoot
        {...(at > 0 && { back: () => go(at - 1) })}
        main={{
          label: last ? "Submit" : skip ? "Skip" : "Next",
          quiet: skip,
          disabled: last && !ready,
          busy,
          onPress: () => {
            if (skip) set(NOTHING);
            advance();
          },
        }}
      />
    </AskedCard>
  );
}
