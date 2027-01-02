import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const source = (file: string): string => stripComments(srcFile(`team/${file}`));

process.stdout.write("\nthe team page: project, squad, skills, apps, autopilot\n");
{
  const page = source("projects/ProjectPage.tsx");
  const frame = source("projects/ProjectFrame.tsx");
  const menuOf = source("projects/menu.tsx");
  const props = source("projects/ProjectProps.tsx");
  const fields = source("projects/fields.tsx");
  const process_ = source("processes/ProjectProcess.tsx");
  check("a project's properties are rows of quiet values: no native date, no boxed dropdown", [/type="date"/.test(props + fields), /\bDropdown\b|\bFIELD\b/.test(props + fields + process_)], [false, false]);
  check("status, lead and priority are always rows; start and due stand behind what is set, access and process always", [
    /<PropRow name="Status"[ >]/.test(props),
    /<PropRow name="Lead"[ >]/.test(props),
    /<PropRow name="Priority"[ >]/.test(props),
    /project\.startOn !== null && \(\s*<PropRow name="Start"/.test(props),
    /project\.dueOn !== null && \(\s*<PropRow name="Due"/.test(props),
    /<PropRow name="Process"[ >]/.test(props),
    /<PropRow name="Access"[ >]/.test(props),
  ], [true, true, true, true, true, true, true]);
  check("an unset day is offered under Add, and an overdue one is red with its word in a title", [/<ActionMenu\b/.test(props), /<DaySpan\b/.test(props), /tone=\{overdue \? "late" : "normal"\}/.test(props), /title=\{overdue \? "Overdue"/.test(props)], [true, true, true, true]);
  check("the panel is docked and foldable at the right, over the content where there is no room, and apart on the board", [/<SidePane label="Properties" docked=\{docked\} over=/.test(frame), /reemoat\.team\.propsHidden/.test(frame), /reemoat\.team\.boardProps/.test(frame)], [true, true, true]);
  check("one head over three tabs, and one frame that holds all three", [/value: "overview"[\s\S]*value: "tasks"[\s\S]*value: "activity"/.test(frame), /<ProjectFrame\b/.test(page), /<ProjectFrame\b/.test(source("views/TasksPage.tsx"))], [true, true, false]);
  check("the head is New task, … and the panel; what else is done to a project is in the one menu, delete last and red after a line", [
    /icon=\{SquarePen\} label="New task"/.test(frame), /label="Project actions"/.test(frame), /useProjectMenu\("page"/.test(frame), /\bFollow\b/.test(frame),
    /"Restore" : "Archive"[\s\S]*kind: "line"[\s\S]*Delete…[\s\S]*danger: true/.test(menuOf), /"Following" : "Follow"/.test(menuOf),
  ], [true, true, true, false, true, true]);
  check("a project's name and description are edited in place, the description always drawn", [/<Editable value=\{project\.name\}/.test(page), /<Editable value=\{project\.description \?\? ""\}/.test(page)], [true, true]);
  check("the overview holds no list of tasks, no activity and no people, and check-ins only under an agent as lead", [/<TaskRow\b/.test(page), /<People\b/.test(page), /agentLead && <CheckinSection/.test(page), /makes && empty && \(/.test(page)], [false, false, true, true]);

  const squad = source("squads/SquadPage.tsx");
  const newSquad = source("squads/NewSquad.tsx");
  const squadActs = source("squads/actions.tsx");
  check("a squad's page has its trail, one main button and a menu; a role is a field on its row", [
    /<Trail parent="Squads"/.test(squad), /<Trail parent="Squads"/.test(newSquad), [...squad.matchAll(/kind="(primary|finish)"/g)].length, /kind="primary"[^\n]*>Assign work</.test(squad), /<IconButton icon=\{Archive\}/.test(squad), /label=\{`Role of/.test(squad),
  ], [true, true, 1, true, false, true]);
  check("its menu is Export, Create agent on the page, a line and Archive… last and red, each to those who may", [
    /label: "Export"[\s\S]*label: "Create agent"[\s\S]*kind: "line"[\s\S]*label: "Archive…"[^\n]*danger: true/.test(squadActs), /writes && live \? \[\{ kind: "act", label: "Export"/.test(squadActs), /live && squad\.may\.change \? \[\{ kind: "line"/.test(squadActs),
  ], [true, true, true]);
  check("a squad is brought in and made from one +, and Create is the pink one", [/label: "New squad"[\s\S]*label: "Import squad"/.test(squadActs), /kind="finish"[^\n]*>Create squad</.test(newSquad), /kind="primary"[^\n]*>Start import</.test(source("squads/ImportSquad.tsx"))], [true, true, true]);
  check("a squad's members are removed from their own …, and no boxed dropdown is left", [/Remove from the squad/.test(squad), /<RowActions/.test(squad), /\bDropdown\b/.test(squad)], [true, true, false]);

  const skills = source("skills/SkillsPage.tsx");
  const skill = source("skills/SkillPage.tsx");
  check("skills are a table with + in the header and Import… in its menu", [/<Table\b/.test(skills), /label="New skill"/.test(skills), /label: "Import…"/.test(skills), /<Button size="sm">\s*<Icon as=\{Upload\}/.test(skills)], [true, true, true, false]);
  check("a skill says its name once in the header and once in the field, and History is quiet", [/<h1/.test(skill), /<Trail parent="Skills"/.test(skill), /<Button size="sm" tone="ghost" onClick=\{\(\) => setHistory\(true\)\}/.test(skill), /sourceWords\(skill\.source\)/.test(skill)], [false, true, true, true]);

  const apps = source("apps/AppsPart.tsx");
  const appsPage = source("apps/AppsPage.tsx");
  check("apps are a table of app, whose account and state, and the + is in the header", [/<Table\b/.test(apps), /Whose account/.test(apps), /id: "state"/.test(apps), /label="New app"/.test(appsPage), /<Button size="sm" onClick=\{add\}>/.test(apps)], [true, true, true, true, false]);

  const auto = source("automation/AutopilotPage.tsx");
  const triggers = source("automation/Triggers.tsx");
  const autoTable = source("automation/AutopilotTable.tsx");
  const autoSide = source("automation/AutopilotSide.tsx");
  check("an autopilot is read first: its name alone in the head, the arrow back on a phone only, Run now as the one main button, Edit and a menu, and no form or switch in the table", [
    !/<Trail/.test(auto) && ["AutopilotPage", "AutopilotForm", "WakeupList"].every((file) => [...source(`automation/${file}.tsx`).matchAll(/<PageHeader[\s\S]*?(?:\/>|>)\n/g)].length > 0 && !/<PageHeader[^>]*\sback=\{/.test(source(`automation/${file}.tsx`)) && /hone && \{ back: <IconButton icon=\{ArrowLeft\}/.test(source(`automation/${file}.tsx`))), [...auto.matchAll(/kind="(primary|finish)"/g)].length, /kind="primary"[^\n]*>Run now</.test(auto), /kind="quiet"[^\n]*>Edit</.test(auto), /<Foot>/.test(auto), /\bSwitch\b/.test(autoTable),
  ], [true, 1, true, true, false, false]);
  check("a row and the page have one menu: Pause or Resume, Copy link, a line and Delete…", [/active \? "Pause" : "Resume"/.test(autoTable), /label: "Copy link"/.test(autoTable), /kind: "line" \} as const, \{ kind: "act", label: "Delete…"/.test(autoTable), /actions\.items\(autopilot, "page"\)/.test(auto)], [true, true, true, true]);
  check("an autopilot's triggers and helpers are rows with a …, and no icon button is left on them", [/<RowActions/.test(triggers), /<RowActions/.test(autoSide), /<IconButton[^>]*icon=\{(Pencil|Trash2)\}/.test(triggers.slice(triggers.indexOf("function One"), triggers.indexOf("function Address"))), /\bDropdown\b/.test(auto)], [true, true, false, false]);

  const consent = source("connections/ConsentPage.tsx");
  check("the consent page shows the address, the program and the workspace whole: wrapped, not cut, not in a value slot", [/wrap-anywhere">\{screen\.redirectUri\}/.test(consent), /truncate/.test(consent), /value=\{screen\./.test(consent), /rounded-xl bg-surface/.test(consent)], [true, false, false, false]);
}
