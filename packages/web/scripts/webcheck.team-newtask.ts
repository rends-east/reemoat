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
  check("the frame draws the title and the words with no border and grows the words to the content", [/bg-transparent text-lg font-semibold/.test(sheet), /<GrowArea\b/.test(sheet), /most="half"/.test(sheet), /\bborder\b/.test(sheet.match(/<input[\s\S]*?\/>/)?.[0] ?? "")], [true, true, true, false]);
  check("the window stands in the middle of the screen and rises from the foot on a phone", [/\bitems-end\b/.test(sheet), /\bsm:items-center\b/.test(sheet), /sm:items-start/.test(sheet)], [true, true, false]);
  check("both ways stand in one frame, mounted once, so a switch never opens the window again, and use no boxed Dropdown, FIELD or Modal", [(task.match(/<Sheet\b/g) ?? []).length === 1, !/<Sheet\b/.test(ask), /\bDropdown\b|\bFIELD\b|<Modal\b/.test(task + ask)], [true, true, false]);
  check("the pickers are quiet picks and chips, and the labels are one chip rather than poured out", [(task.match(/look="chip"/g) ?? []).length, /<LabelsChip\b/.test(task), /aria-label="Labels"[\s\S]*tabPill/.test(task)], [3, true, false]);
  check("a chip says its value, labels as dots and a count", [/`\$\{picked\.length\} labels`/.test(chips), /\$\{name\} \$\{dayText\(day, today\)\}/.test(chips)], [true, true]);
  check("the main button says what happens, its shortcut is in the hint and not in the button", [/agent === undefined \? "Create task" : "Create and start"/.test(task), /shortcut="send"/.test(task), /SHORTCUT/.test(task) || /SHORTCUT/.test(chips)], [true, true, false]);
  check("an empty title never makes the button dead: it marks the field and takes the focus", [/const held = busy \|\| files\.waiting \|\| files\.failed;/.test(task), /setBare\(true\);\s*nameRef\.current\?\.focus\(\)/.test(task)], [true, true]);
  check("the grey line about starting is gone, and 'Create another' stands in the toast after, not under the button", [/starts as soon as the task is created/.test(task), /label: "Create another"/.test(task), /Create another<\/|label: again/.test(task)], [false, true, false]);
  check("the head carries the parent's key for a subtask", /New subtask of \$\{parent === undefined \? "a task" : taskKey\(parent\)\}/.test(task), true);
}
