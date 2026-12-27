import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const source = (file: string): string => stripComments(srcFile(`team/board/${file}`));

process.stdout.write("\nthe team page: writing a new task\n");
{
  const sheet = source("Sheet.tsx");
  const task = source("NewTask.tsx");
  const ask = source("AskAgent.tsx");
  const chips = source("Chips.tsx");
  check("the frame knows nothing of tasks: no import of the store, the context, the types or a word of the domain", [/from "\.\.\/(context|types|store|api|prefs)/.test(sheet), /\b(task|agent|squad|project)s?\b/i.test(sheet)], [false, false]);
  check("the frame draws the title and the words with no border and grows the words to the content", [/bg-transparent text-lg font-semibold/.test(sheet), /scrollHeight/.test(sheet), /max-h-\[50dvh\]/.test(sheet), /\bborder\b/.test(sheet.match(/<input[\s\S]*?\/>/)?.[0] ?? "")], [true, true, true, false]);
  check("the dialog's top edge is fixed, so typing moves only the bottom", /sm:items-start sm:p-4 sm:pt-\[8dvh\]/.test(sheet), true);
  check("both dialogs stand in the frame and use no boxed Dropdown, FIELD or Modal", [/<Sheet\b/.test(task), /<Sheet\b/.test(ask), /\bDropdown\b|\bFIELD\b|<Modal\b/.test(task + ask)], [true, true, false]);
  check("the pickers are quiet picks and chips, and the labels are one chip rather than poured out", [(task.match(/look="chip"/g) ?? []).length, /<LabelsChip\b/.test(task), /aria-label="Labels"[\s\S]*tabPill/.test(task)], [3, true, false]);
  check("a chip says its value, labels as dots and a count", [/`\$\{picked\.length\} labels`/.test(chips), /\$\{name\} \$\{dayText\(day, today\)\}/.test(chips)], [true, true]);
  check("the main button says what happens, with the shortcut inside it", [/agent === undefined \? "Create task" : "Create and start"/.test(task), /\{SHORTCUT\}/.test(task), /"⌘↵" : "Ctrl ↵"/.test(chips)], [true, true, true]);
  check("an empty title never makes the button dead: it marks the field and takes the focus", [/const held = busy \|\| files\.waiting \|\| files\.failed;/.test(task), /setBare\(true\);\s*nameRef\.current\?\.focus\(\)/.test(task)], [true, true]);
  // CONTRACT-77 6: 'Create another' is offered after, in the toast beside Open, never under the button before.
  check("the grey line about starting is gone, and 'Create another' stands in the toast after, not under the button", [/starts as soon as the task is created/.test(task), /label: "Create another"/.test(task), /Create another<\/|label: again/.test(task)], [false, true, false]);
  check("the head carries the parent's key for a subtask", /New subtask of \$\{parent === undefined \? "a task" : taskKey\(parent\)\}/.test(task), true);
}
