/** The ready-made autopilots, as data: each a schedule and a runbook the form is filled with. */
export interface Template {
  id: string;
  name: string;
  line: string;
  mark: "news" | "pulls" | "bug" | "report" | "shield" | "book";
  cron: string;
  runbook: string;
}

const steps = (goal: string, list: readonly string[]): string => `Goal: ${goal}\n\n${list.map((one, at) => `${at + 1}. ${one}`).join("\n")}`;

export const TEMPLATES: readonly Template[] = [
  {
    id: "news",
    name: "Daily news digest",
    line: "What happened yesterday that the team should know",
    mark: "news",
    cron: "0 9 * * *",
    runbook: steps("a short digest of the news that touches our work.", [
      "Read the project's description to learn which subjects and dependencies matter to us.",
      "Look up what was published about them in the last 24 hours.",
      "Keep at most seven items, each with one sentence on why it matters here and its link.",
      "Drop anything already reported in an earlier digest.",
      "Comment the digest on this task and mention whoever has to act on an item.",
    ]),
  },
  {
    id: "pulls",
    name: "Pull request reminder",
    line: "Point at pull requests that wait for a review",
    mark: "pulls",
    cron: "0 10 * * 1-5",
    runbook: steps("no pull request waits unnoticed.", [
      "List the open pull requests of the repositories you were given.",
      "Keep those that have had no review for more than a day.",
      "For each, note its author, its age and one line on what it changes.",
      "Comment the list on this task with links, the oldest first.",
      "Mention the people whose review is asked for; say so plainly if nothing waits.",
    ]),
  },
  {
    id: "bugs",
    name: "Bug triage",
    line: "Sort new bug reports by how much they cannot wait",
    mark: "bug",
    cron: "0 9 * * 1-5",
    runbook: steps("every new bug report has a priority and a next step.", [
      "Find the tasks reporting a bug that were opened since the last triage.",
      "Try to reproduce each from what it says; ask its author for what is missing.",
      "Comment the likely cause and the priority you propose, with your reason.",
      "Name duplicates and link them to the first report.",
      "Comment a summary on this task and mention people for what is urgent.",
    ]),
  },
  {
    id: "weekly",
    name: "Weekly progress report",
    line: "What was finished, what moves and what is stuck",
    mark: "report",
    cron: "0 17 * * 1",
    runbook: steps("the team reads one page about its week.", [
      "Collect the tasks closed in the last seven days and the changes merged.",
      "Collect what is in progress and who holds it.",
      "Find what is blocked or has not moved for a week, and why.",
      "Write three short parts: Done, In progress, Stuck.",
      "Comment the report on this task and mention whoever can unblock the stuck ones.",
    ]),
  },
  {
    id: "audit",
    name: "Dependency audit",
    line: "Known vulnerabilities and outdated packages",
    mark: "shield",
    cron: "0 8 * * 1",
    runbook: steps("we know what in our dependencies is unsafe or far behind.", [
      "Run the package manager's audit and outdated checks in the repository.",
      "For each vulnerability, say whether our code reaches it.",
      "List major updates and what each would break.",
      "Do not change any file; propose the updates in order of risk.",
      "Comment the findings on this task and mention people for anything critical.",
    ]),
  },
  {
    id: "docs",
    name: "Documentation check",
    line: "Recent changes that the documentation does not say yet",
    mark: "book",
    cron: "0 14 * * 1",
    runbook: steps("the documentation says what the code does.", [
      "Read the changes merged in the last seven days.",
      "For each, find the page or the comment that should describe it.",
      "List what is missing or now wrong, with the file and the line.",
      "Comment the list on this task and mention the authors of those changes.",
    ]),
  },
];

export const templateOf = (id: string | null | undefined): Template | undefined => TEMPLATES.find((one) => one.id === id);
