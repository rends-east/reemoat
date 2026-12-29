import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const source = (file: string): string => stripComments(srcFile(`team/${file}`));

process.stdout.write("\nthe team page: project, squad, skills, apps, autopilot\n");
{
  const page = source("projects/ProjectPage.tsx");
  const props = source("projects/ProjectProps.tsx");
  const fields = source("projects/fields.tsx");
  const process_ = source("processes/ProjectProcess.tsx");
  check("a project's properties are rows of quiet values: no native date, no boxed dropdown", [/type="date"/.test(props + fields), /\bDropdown\b|\bFIELD\b/.test(props + fields + process_)], [false, false]);
  check("status, lead and priority are always rows; start and due stand behind what is set, access and process always", [
    /<PropRow name="Status">/.test(props),
    /<PropRow name="Lead">/.test(props),
    /<PropRow name="Priority">/.test(props),
    /project\.startOn !== null && \(\s*<PropRow name="Start">/.test(props),
    /project\.dueOn !== null && \(\s*<PropRow name="Due"/.test(props),
    /<PropRow name="Process">/.test(props),
    /<PropRow name="Access">/.test(props),
  ], [true, true, true, true, true, true, true]);
  check("an unset day is offered under Add, and an overdue one is red with its word in a title", [/<ActionMenu\b/.test(props), /<Calendar\b/.test(props), /tone=\{overdue \? "late" : "normal"\}/.test(props), /title=\{overdue \? "Overdue"/.test(props)], [true, true, true, true]);
  check("the panel is docked and foldable at the right, and stands under the description on a phone", [/<aside aria-label="Properties"/.test(page), /reemoat\.team\.propsHidden/.test(page), /!wide && inline/.test(page)], [true, true, true]);
  const header = page.slice(page.indexOf("<PageHeader\n"), page.indexOf("</PageHeader>"));
  check("the header is Follow, New task, … and the panel; archive and delete are in the menu, delete last and red after a line", [
    /Follow/.test(header), /icon=\{SquarePen\}/.test(header), /label="Project actions"/.test(header),
    /Archive project/.test(page) && /kind: "line"[\s\S]*label: "Delete…"[\s\S]*danger: true/.test(page),
  ], [true, true, true, true]);
  check("a project's name and description are edited in place, the description always drawn", [/<Editable value=\{project\.name\}/.test(page), /<Editable value=\{project\.description \?\? ""\}/.test(page)], [true, true]);
  const order = ["<Tasks project", "<ProjectRepos", "<CheckinSection", "<ProjectActivity"].map((one) => page.indexOf(one));
  check("tasks, repositories, check-ins and activity stand in that order", order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!)), true);

  const squad = source("squads/SquadPage.tsx");
  const newSquad = source("squads/NewSquad.tsx");
  check("a squad's header is its trail and a menu with Archive…; a role is text until touched", [/<Trail parent="Squads"/.test(squad), /<Trail parent="Squads"/.test(newSquad), /label: "Archive…"[\s\S]*danger: true/.test(squad), /function RoleDialog/.test(source("squads/RoleDialog.tsx")), /<IconButton icon=\{Archive\}/.test(squad)], [true, true, true, true, false]);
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
  // CONTRACT-70: the main act stands after what one fills in, so Run now is in the page's foot, not its header.
  check("an autopilot's header is its trail and a menu, Run now is the one main button in the foot, and the menu has Pause or Resume, a line and Archive…", [
    /<Trail parent="Automation"/.test(auto), /<Foot>[\s\S]{0,200}kind="primary"[^>]*>[^<]*Run now/.test(auto), /label: "Pause"/.test(auto), /label: "Resume"/.test(auto), /kind: "line" \},\s*\{ kind: "act", label: "Archive…"/.test(auto), /<IconButton[^>]*icon=\{(Archive|Pause|Play|Zap)\}/.test(auto),
  ], [true, true, true, true, true, false]);
  check("an autopilot's triggers and helpers are rows with a …, and no icon button is left on them", [/<RowActions/.test(triggers), /<RowActions/.test(auto), /<IconButton[^>]*icon=\{(Pencil|Trash2)\}/.test(triggers.slice(triggers.indexOf("function One"), triggers.indexOf("function Address"))), /\bDropdown\b/.test(auto)], [true, true, false, false]);

  // CONTRACT-81 2: what a person decides a program's trust by is shown whole, never cut.
  const consent = source("connections/ConsentPage.tsx");
  check("the consent page shows the address, the program and the workspace whole: wrapped, not cut, not in a value slot", [/wrap-anywhere">\{screen\.redirectUri\}/.test(consent), /truncate/.test(consent), /value=\{screen\./.test(consent), /rounded-xl bg-surface/.test(consent)], [true, false, false, false]);
}
