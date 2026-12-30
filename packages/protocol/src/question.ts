/** An agent's questions to a person: the one shape of the server, the machine and the page, its reading and its words. */

export interface AskedOption {
  id: string;
  label: string;
  description: string | null;
  recommended: boolean;
}

export interface AskedItem {
  id: string;
  type: "single" | "multiple";
  title: string;
  description: string | null;
  options: AskedOption[];
  allowOther: boolean;
}

export interface ItemAnswer {
  questionId: string;
  optionIds: string[];
  other: string | null;
}

export interface AskedAnswer {
  by: string;
  at: number;
  answers: ItemAnswer[];
  note: string | null;
  commentId?: string;
  messageId?: string;
}

export interface Question {
  text: string | null;
  items: AskedItem[];
  agentId: string;
  state: "open" | "answered" | "dismissed" | "closed";
  answer: AskedAnswer | null;
  dismissed: { by: string; at: number } | null;
  /** By the agent itself; `replacedBy` is the comment or message of its newer question. */
  closed: { by: string; at: number; replacedBy?: string } | null;
}

/** What an agent asks, before the server knows who asked. */
export type Asked = Pick<Question, "text" | "items">;

export const QUESTION_LIMITS = {
  items: 10,
  title: 300,
  description: 1_000,
  optionsMin: 2,
  optionsMax: 6,
  label: 120,
  optionDescription: 300,
  other: 2_000,
  note: 2_000,
} as const;

const ID = /^[\w.-]{1,64}$/;

/** A refusal in words; thrown inside, returned outside. */
class Wrong extends Error {}

const fail = (message: string): never => {
  throw new Wrong(message);
};

const reading = <T>(read: () => T): T | string => {
  try {
    return read();
  } catch (error) {
    if (error instanceof Wrong) return error.message;
    throw error;
  }
};

const record = (value: unknown, what: string): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : fail(`${what} must be an object`);

const list = (value: unknown, what: string): unknown[] => (Array.isArray(value) ? value : fail(`${what} must be a list`));

function words(value: unknown, what: string, max: number): string {
  const read = typeof value === "string" ? value.trim() : "";
  if (read === "" || read.length > max || read.includes("mention://")) fail(`${what} is 1 to ${max} characters and mentions nobody`);
  return read;
}

const optional = (value: unknown, what: string, max: number): string | null => (value === undefined || value === null || value === "" ? null : words(value, what, max));

function flag(value: unknown, what: string, unsaid: boolean): boolean {
  if (value === undefined || value === null) return unsaid;
  return typeof value === "boolean" ? value : fail(`${what} must be true or false`);
}

/** The agent's ids kept, the rest given ones that no other of them has. */
function named(raw: Record<string, unknown>[], prefix: string, what: string): string[] {
  const taken = new Set<string>();
  const own = raw.map((one) => {
    const id = one["id"];
    if (id === undefined || id === null || id === "") return null;
    if (typeof id !== "string" || !ID.test(id) || taken.has(id)) return fail(`${what} ids are 1 to 64 letters, digits, "_", "." or "-", none twice`);
    taken.add(id);
    return id;
  });
  let next = 0;
  return own.map((id) => {
    if (id !== null) return id;
    let made: string;
    do made = `${prefix}${(next += 1)}`;
    while (taken.has(made));
    taken.add(made);
    return made;
  });
}

function itemOptions(value: unknown): AskedOption[] {
  const { optionsMin, optionsMax, label, optionDescription } = QUESTION_LIMITS;
  const raw = list(value, "options").map((one) => (typeof one === "string" ? { label: one } : record(one, "an option")) as Record<string, unknown>);
  if (raw.length < optionsMin || raw.length > optionsMax) fail(`options are ${optionsMin} to ${optionsMax}`);
  const ids = named(raw, "o", "option");
  const read = raw.map((one, at) => ({
    id: ids[at] as string,
    label: words(one["label"], "an option", label),
    description: optional(one["description"], "an option's description", optionDescription),
    recommended: flag(one["recommended"], "recommended", false),
  }));
  if (new Set(read.map((one) => one.label)).size !== read.length) fail("options of a question are different ones");
  return read;
}

function askedItems(value: unknown): AskedItem[] {
  const raw = list(value, "questions").map((one) => record(one, "a question"));
  if (raw.length < 1 || raw.length > QUESTION_LIMITS.items) fail(`questions are 1 to ${QUESTION_LIMITS.items}`);
  const ids = named(raw, "q", "question");
  return raw.map((one, at) => {
    const type = one["type"] ?? "single";
    if (type !== "single" && type !== "multiple") fail('type is "single" or "multiple"');
    const options = itemOptions(one["options"]);
    if (type === "single" && options.filter((option) => option.recommended).length > 1) fail("a single choice has at most one recommended option");
    return {
      id: ids[at] as string,
      type: type as AskedItem["type"],
      // A title is one line wherever it is written out.
      title: words(one["title"], "a title", QUESTION_LIMITS.title).replace(/\s+/g, " "),
      description: optional(one["description"], "a description", QUESTION_LIMITS.description),
      options,
      allowOther: flag(one["allowOther"], "allowOther", true),
    };
  });
}

/** The one item of the shape that had one question of plain words. */
function oldItem(wanted: Record<string, unknown>): AskedItem {
  const multiple = flag(wanted["multiple"], "multiple", false);
  return askedItems([{ type: multiple ? "multiple" : "single", title: wanted["question"], description: wanted["note"], options: wanted["options"] }])[0] as AskedItem;
}

/** A request to ask, of either shape; a string says what is wrong with it. `text` has a comment's limit, which the caller holds. */
export function readAsked(wanted: Record<string, unknown>): Asked | string {
  return reading(() => {
    if (wanted["questions"] === undefined && wanted["question"] !== undefined) return { text: null, items: [oldItem(wanted)] };
    const text = wanted["text"] ?? null;
    if (text !== null && typeof text !== "string") fail("text must be a string");
    return { text: (text as string | null)?.trim() || null, items: askedItems(wanted["questions"]) };
  });
}

/** A kept question of either shape; null for what is none. */
export function readQuestion(stored: unknown): Question | null {
  if (typeof stored !== "object" || stored === null) return null;
  const kept = stored as Record<string, unknown>;
  if (Array.isArray(kept["items"])) return { ...(stored as Question), closed: (stored as Question).closed ?? null };
  if (typeof kept["question"] !== "string" || !Array.isArray(kept["options"])) return null;
  const options = (kept["options"] as string[]).map((label, at) => ({ id: `o${at + 1}`, label, description: null, recommended: false }));
  const note = typeof kept["note"] === "string" ? kept["note"] : null;
  const answer = (kept["answer"] ?? null) as { by: string; choices: string[]; at: number; commentId?: string; messageId?: string } | null;
  return {
    text: null,
    items: [{ id: "q1", type: kept["multiple"] === true ? "multiple" : "single", title: kept["question"], description: note, options, allowOther: true }],
    agentId: String(kept["agentId"] ?? ""),
    state: answer === null ? "open" : "answered",
    answer:
      answer === null
        ? null
        : {
            by: answer.by,
            at: answer.at,
            answers: [{ questionId: "q1", optionIds: options.filter((one) => answer.choices.includes(one.label)).map((one) => one.id), other: null }],
            note: null,
            ...(answer.commentId === undefined ? {} : { commentId: answer.commentId }),
            ...(answer.messageId === undefined ? {} : { messageId: answer.messageId }),
          },
    dismissed: null,
    closed: null,
  };
}

/** A person's own words call nobody: a mention in them is left as its name. */
const unlinked = (text: string): string => text.replace(/\[((?:\\.|[^\]\\])*)\]\(\s*mention:\/\/[^)]*\)/g, "$1").replaceAll("mention://", "mention:");

function own(value: unknown, what: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return fail(`${what} must be a string`);
  const read = value.trim();
  if (read.length > max) fail(`${what} is at most ${max} characters`);
  return unlinked(read) || null;
}

/** A request to answer; an item with nothing chosen and nothing written is left out. */
export function readAnswer(items: readonly AskedItem[], wanted: Record<string, unknown>): Pick<AskedAnswer, "answers" | "note"> | string {
  return reading(() => {
    const seen = new Set<string>();
    const answers: ItemAnswer[] = [];
    for (const raw of list(wanted["answers"] ?? [], "answers").map((one) => record(one, "an answer"))) {
      const item = items.find((one) => one.id === raw["questionId"]) ?? fail("there is no such question");
      if (seen.has(item.id)) fail("a question is answered once");
      seen.add(item.id);
      const chosen = list(raw["optionIds"] ?? [], "optionIds");
      if (!chosen.every((id) => item.options.some((option) => option.id === id))) fail("optionIds must be options of the question");
      const optionIds = item.options.filter((option) => chosen.includes(option.id)).map((option) => option.id);
      const other = own(raw["other"], "other", QUESTION_LIMITS.other);
      if (other !== null && !item.allowOther) fail("that question takes no other answer");
      if (item.type === "single" && optionIds.length + (other === null ? 0 : 1) > 1) fail("that question takes one answer");
      if (optionIds.length > 0 || other !== null) answers.push({ questionId: item.id, optionIds, other });
    }
    const note = own(wanted["note"], "note", QUESTION_LIMITS.note);
    if (answers.length === 0 && note === null) fail("an answer says something");
    return { answers, note };
  });
}

const quoted = (text: string): string => text.split("\n").map((line) => (line === "" ? ">" : `> ${line}`)).join("\n");

/** The words of an answer, as the reply posted under the question. */
export function written(items: readonly AskedItem[], answers: readonly ItemAnswer[], note: string | null): string {
  const blocks: string[] = [];
  const left: string[] = [];
  for (const item of items) {
    const said = answers.find((one) => one.questionId === item.id);
    if (said === undefined) {
      left.push(item.title);
      continue;
    }
    const labels = item.options.filter((option) => said.optionIds.includes(option.id)).map((option) => option.label);
    blocks.push(`**${item.title}**`);
    if (labels.length > 0) blocks.push(labels.length === 1 ? (labels[0] as string) : labels.map((label) => `- ${label}`).join("\n"));
    if (said.other !== null) blocks.push(quoted(said.other));
  }
  if (left.length > 0) blocks.push("Not answered:", left.map((title) => `- ${title}`).join("\n"));
  if (note !== null) blocks.push(note);
  return blocks.join("\n\n");
}

/** The question as plain Markdown, for what reads a comment's or a message's text. */
export function writtenQuestion(asked: Asked): string {
  const blocks = asked.text === null ? [] : [asked.text];
  for (const item of asked.items) {
    blocks.push(item.title);
    if (item.description !== null) blocks.push(item.description);
    blocks.push(item.options.map((option) => `- ${option.label}${option.description === null ? "" : `: ${option.description}`}`).join("\n"));
  }
  return blocks.join("\n\n");
}
