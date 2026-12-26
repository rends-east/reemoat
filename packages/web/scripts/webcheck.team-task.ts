import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const source = (file: string): string => stripComments(srcFile(`team/${file}`));

process.stdout.write("\nthe team page: the task page\n");
{
  const row = source("task/PropRow.tsx");
  const props = source("task/Props.tsx");
  const ties = source("task/Ties.tsx");
  const subtasks = source("task/Subtasks.tsx");
  const page = source("task/TaskPage.tsx");
  const activity = source("task/Activity.tsx");
  const wakeups = source("automation/Wakeups.tsx");
  const editable = source("task/Editable.tsx");
  check("a property row knows nothing of tasks", [/from "\.\.\/(context|types|store|api)/.test(row), /\b(task|agent|project)s?\b/i.test(row)], [false, false]);
  check("no property is a native date field or a boxed dropdown", [/type="date"/.test(props + ties), /\bDropdown\b|\bFIELD\b/.test(props + ties)], [false, false]);
  check("status, assignee and priority are rows with no condition; the others stand behind what is set", [
    /<PropRow name="Status">/.test(props),
    /<PropRow name="Assignee">/.test(props),
    /<PropRow name="Priority">/.test(props),
    ["project", "start", "due", "labels", "parent", "stage", "waits", "blocks", "duplicate"].filter((key) => !new RegExp(`\\{set\\.${key}\\b`).test(props)),
  ], [true, true, true, []]);
  check("an unset property is offered in one menu, and each one opens its own picker", [/<ActionMenu\b/.test(props), /picking === "labels"/.test(props), /picking === "due"/.test(props), /picking === "duplicate"/.test(props)], [true, true, true, true]);
  check("the assignee list is searched and ends in the two pages", [/search\s*\n?\s*onChange/.test(props) || /\bsearch\b/.test(props), /Squad’s page/.test(props), /Agent’s page/.test(props)], [true, true, true]);
  check("an overdue day is red and says so by title, with no second line", [/tone=\{overdue\(task, Date\.now\(\)\) \? "late" : "normal"\}/.test(props), /title=\{overdue\(task, Date\.now\(\)\) \? "Overdue"/.test(props), /text-2xs font-medium text-danger/.test(props)], [true, true, false]);
  check("a stage is a number until pressed, and no field is drawn at rest", [/draft === null/.test(subtasks), /FIELD/.test(subtasks.slice(subtasks.indexOf("if (draft === null)"), subtasks.indexOf("const commit")))], [true, false]);
  check("followers are one row that opens a popover", [/<PropRow name="Followers">/.test(props), /<Popover[\s\S]*label="Followers"/.test(props), /<Disclosure[^>]*Followers/.test(props)], [true, true, false]);
  check("collapsing threads is in the page's menu and only where there is a thread", [/Collapse threads/.test(activity), /\.\.\.\(threads \? \[/.test(page), /Collapse threads/.test(page)], [false, true, true]);
  check("an empty wake-ups section is not drawn and the page's menu adds one", [/some && \(/.test(wakeups), /Add a wake-up/.test(page), /adding=\{wakeup\}/.test(page)], [true, true, true]);
  check("the description is read and written in one box, its text stays text and a small button is the keyboard's way in", [(editable.match(/\$\{PROSE\}/g) ?? []).length, /role="button"/.test(editable), /label=\{`Edit \$\{label\.toLowerCase\(\)\}`\}/.test(editable)], [2, false, true]);
  check("fitting keeps the scroller's place, refits on resize and focuses without scrolling", [/holder\.scrollTop = kept/.test(editable), /addEventListener\("resize"/.test(editable), /preventScroll: true/.test(editable), /autoFocus/.test(editable)], [true, true, true, false]);
  const keys = source("task/keys.ts");
  check("a key finds the button on the row or on the button itself, and an unset property is asked for by event", [/button\[data-key=/.test(keys), /ADD_EVENT/.test(keys), /ADD_EVENT/.test(props)], [true, true, true]);
  check("Enter in the labels search takes what was typed: nothing when empty, the exact name, then the new one", [/typed/.test(ties), /needle === "" \? undefined : \(exact \?\? made/.test(ties)], [true, true]);
  check("overdue is a word in the row and a duplicate's original can be changed and says what a status does", [/>Overdue</.test(props), /Change the original/.test(props), (props.match(/removes the mark/g) ?? []).length], [true, true, 2]);
  check("attach and react stand on one line under the description", /<AttachButton onPick=\{attach\} \/>\}\s*<Reactions/.test(page), true);
}
