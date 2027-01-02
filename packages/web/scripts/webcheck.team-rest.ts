import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { byCreation, monthWords, stripOf } = await import("../src/team/views/dates.js");

process.stdout.write("\ndates: the days fill the width and the months are said in words\n");
{
  const due = (startOn: string | null, dueOn: string | null) => stripOf({ startOn, dueOn }, "2027-01-02");
  check("a strip runs from the start to the due date, and without a start from the day the task was made", [due("2026-12-30", "2027-01-06"), due(null, "2027-01-06")], [{ from: "2026-12-30", to: "2027-01-06" }, { from: "2027-01-02", to: "2027-01-06" }]);
  check("a due date before the task was made is its own day, a start alone its own, and no dates draw nothing", [due(null, "2026-12-20"), due("2027-01-09", null), due(null, null)], [{ from: "2026-12-20", to: "2026-12-20" }, { from: "2027-01-09", to: "2027-01-09" }, null]);
  check("tasks stand by creation, dated or not, equal moments by number", byCreation([{ createdAt: 2, number: 3 }, { createdAt: 1, number: 2 }, { createdAt: 1, number: 1 }]).map((one) => one.number), [1, 2, 3]);
  check("the first month has its year", monthWords("2026-12-21", "2026-12-21"), "December 2026");
  check("a later month is its name", monthWords("2027-02-01", "2026-12-21"), "February");
  check("a January has its year", monthWords("2027-01-01", "2026-12-21"), "January 2027");
  const gantt = stripComments(srcFile("team/views/Gantt.tsx"));
  check("no short month is drawn", /month: "short"/.test(gantt), false);
  check("a sideways swipe stays in the scroller", gantt.includes("overscroll-x-contain"), true);
  check("the dates are one list: no group of tasks without dates, no line that says there is none, the month in the corner", [/Without dates|No task here has a date|GroupGround/.test(gantt), /dueOn/.test(gantt)], [false, true]);
  check("another order only when one was chosen", [/definition\.sort\.key === "manual"/.test(gantt), /unsorted \? byCreation\(all\) : all/.test(gantt)], [true, true]);
  check("the days grow at both ends and nothing holds them", [/seen < page \? 2 \* page : 0/.test(gantt), /span\.days - seen - page < page/.test(gantt), /LONGEST|Math\.min\(1100/.test(gantt)], [true, true, false]);
  check("the due date is a flag, and Today is there only while today is out of sight", [/data-flag=""/.test(gantt), /away \? "" : "invisible"/.test(gantt), /title="Back to today"/.test(gantt)], [true, true, true]);
  check("the row says its key as the list does", gantt.includes("taskKey(task)") && gantt.includes("tabular-nums"), true);
}

process.stdout.write("\nsettings lists: one menu to a row\n");
{
  for (const file of ["settings/StatusesSection.tsx", "settings/LabelsSection.tsx", "settings/QuickActionsSection.tsx", "tools/ToolsPage.tsx"]) {
    const text = stripComments(srcFile(`team/${file}`));
    check(`${file} stands its row's acts in RowActions`, [text.includes("<RowActions"), text.includes("RowMenu")], [true, false]);
    check(`${file} has no pencil and bin side by side`, /icon=\{Pencil\}[\s\S]{0,300}icon=\{Trash2\}/.test(text), false);
  }
  const bot = stripComments(srcFile("team/messengers/BotCard.tsx"));
  check("a bot's keys and disconnecting are act rows of its card, the latter last", /New keys[\s\S]*<DangerRow[^\n]*>Disconnect</.test(bot), true);
  check("opening the bot and linking are quiet words in the card", [bot.includes("LINK_BUTTON"), bot.includes('label="Open the bot"') || bot.includes("Open the bot")], [false, true]);
}

process.stdout.write("\na day is asked by the calendar\n");
{
  for (const file of ["inbox/InboxList.tsx", "chat/ChatWakeups.tsx", "automation/WakeForm.tsx"]) {
    const text = stripComments(srcFile(`team/${file}`));
    check(`${file} asks no native date and time field`, [text.includes('type="datetime-local"'), text.includes("<DayTime")], [false, true]);
  }
  const both = stripComments(srcFile("../../ui/src/DayTime.tsx"));
  check("the day is the calendar's and the time two wheels, two capsules of one height, and no native time field", [both.includes("<DayField"), both.includes("<TimeField"), both.includes('type="time"')], [true, true, false]);
}

process.stdout.write("\nmenus that were cut\n");
{
  const quick = stripComments(srcFile("team/chat/QuickMenu.tsx"));
  check("the quick actions stand in a popover that takes the room there is", [quick.includes("<Popover"), quick.includes("max-h-[50dvh]")], [true, false]);
  const help = stripComments(srcFile("team/shell/HelpMenu.tsx"));
  check("the help menu is the shared menu", [help.includes("<ActionMenu"), help.includes("createPortal")], [true, false]);
  const inbox = stripComments(srcFile("team/inbox/InboxSwitch.tsx"));
  const chat = stripComments(srcFile("team/chat/ChatPage.tsx"));
  check("the inbox and chat header menus are the shared one", [inbox.includes("<MoreMenu"), chat.includes("<MoreMenu"), /<Menu\b/.test(inbox + chat)], [true, true, false]);
}
