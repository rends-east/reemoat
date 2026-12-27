import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { filled, monthWords, spanOf, DAY_WIDTH } = await import("../src/team/views/dates.js");

process.stdout.write("\ndates: the days fill the width and the months are said in words\n");
{
  const span = spanOf([], "2026-12-26");
  const fit = Math.ceil(1200 / DAY_WIDTH);
  check("a short span is stretched to what fits", [filled(span, fit).days, filled(span, fit).first], [fit, span.first]);
  check("a long span is left alone", filled(span, 3), span);
  check("it never passes the longest span", filled(span, 100_000).days <= 1100, true);
  check("the first month has its year", monthWords("2026-12-21", "2026-12-21"), "December 2026");
  check("a later month is its name", monthWords("2027-02-01", "2026-12-21"), "February");
  check("a January has its year", monthWords("2027-01-01", "2026-12-21"), "January 2027");
  const gantt = stripComments(srcFile("team/views/Gantt.tsx"));
  check("no short month is drawn", /month: "short"/.test(gantt), false);
  check("a sideways swipe stays in the scroller", gantt.includes("overscroll-x-contain"), true);
  check("the row says its key as the list does", gantt.includes("taskKey(task)") && gantt.includes("tabular-nums"), true);
}

process.stdout.write("\nsaved views: the grip and the menu\n");
{
  const views = stripComments(srcFile("team/views/SavedViews.tsx"));
  check("a row has the eye and the menu", [views.includes("<RowActions"), views.includes("Hide ${name} from the side panel")], [true, true]);
  check("the menu holds the acts, the destroying one last after a line", /Move down[\s\S]*kind: "line"[\s\S]*Delete…/.test(views), true);
  check("rename and pin are in the menu", [views.includes("Rename or share…"), views.includes('"Unpin" : "Pin"')], [true, true]);
  check("a row is moved by its grip and by the arrows", [views.includes("GripVertical"), views.includes('"ArrowUp"'), views.includes("Move up")], [true, true, true]);
  check("no row of small icon buttons is left", /IconButton[^\n]*(Pencil|Trash2|ArrowUp)/.test(views), false);
}

process.stdout.write("\nsettings lists: one menu to a row\n");
{
  for (const file of ["settings/StatusesSection.tsx", "settings/LabelsSection.tsx", "settings/QuickActionsSection.tsx", "git/RepoList.tsx", "git/Installations.tsx", "tools/ToolsPage.tsx"]) {
    const text = stripComments(srcFile(`team/${file}`));
    check(`${file} stands its row's acts in RowActions`, [text.includes("<RowActions"), text.includes("RowMenu")], [true, false]);
    check(`${file} has no pencil and bin side by side`, /icon=\{Pencil\}[\s\S]{0,300}icon=\{Trash2\}/.test(text), false);
  }
  const bot = stripComments(srcFile("team/messengers/BotCard.tsx"));
  check("a bot's keys and disconnecting are act rows of its card, the latter last", /Replace keys[\s\S]*label="Disconnect"/.test(bot), true);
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
  const inbox = stripComments(srcFile("team/inbox/InboxList.tsx"));
  const chat = stripComments(srcFile("team/chat/ChatPage.tsx"));
  check("the inbox and chat header menus are the shared one", [inbox.includes("<MoreMenu"), chat.includes("<MoreMenu"), /<Menu\b/.test(inbox + chat)], [true, true, false]);
}
