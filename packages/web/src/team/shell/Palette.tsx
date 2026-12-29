import { useAuto } from "../automation/hooks";
import { STATUS_WORD } from "../automation/words";
import { useChats } from "../chat/box";
import { titleOf } from "../chat/model";
import { AlarmClock, BarChart3, CircleDot, Cpu, FileText, FolderClosed, Keyboard, LayoutGrid, Link2, MessageSquare, Pin, Plug, Plus, Repeat, Search, Settings, Signal, Sparkles, SquarePen, UserRound, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, FIELD, Icon, IconButton, menuRow, Spinner } from "../../ui/bits";
import type { Found } from "../api";
import { assigneeItems, assigneeOf, SquadMark, useAssign } from "../board/Assign";
import { useApp } from "../context";
import { titled } from "../docs/model";
import type { FoundDoc } from "../docs/types";
import { AgentAvatar, copy, Modal, PersonAvatar, PRIORITY_NAME, PriorityMark, SMALL_HEADING, StatusMark, taskKey } from "../parts";
import { statusName } from "../statuses";
import { rightsOf } from "../roles";
import { go, href, shareable, useRoute } from "../route";
import { closed, marked } from "../ties";
import { useAllowed } from "../processes/hooks";
import { useViews } from "../views/box";
import { openSetting, SECTION_ICON, useViewer } from "../settings/SettingsMenu";
import { searchSettings } from "../settings/searchIndex";
import { sectionsFor } from "../settings/sections";
import type { Priority, Task } from "../types";
import { byRank, rank, rankProjects, readRecent } from "../views/recent";
import { ProjectIcon } from "../projects/ProjectIcon";
import { useOrderedProjects } from "../projects/FolderTree";
import { NewProject } from "../projects/NewProject";

const WAIT_MS = 300;
const RECENT = 8;

interface Entry {
  id: string;
  group: string | null;
  lead: ReactNode;
  label: ReactNode;
  hint: string;
  excerpt?: ReactNode;
  run(): void;
  /** Leads to a further choice, so the search stays open. */
  keeps?: true;
  /** A task found, which may be given to somebody from here. */
  of?: Task;
}

interface Further {
  what: "status" | "priority" | "assign";
  task: Task;
}

/** A section of results; the one with the best match comes first. */
interface Part {
  best: number;
  entries: Entry[];
}

interface Answer {
  query: string;
  tasks: Found[];
  more: boolean;
  error: string | null;
}

function Marked({ text, query }: { text: string; query: string }): ReactNode {
  return marked(text, query).map((part, index) => (part.hit ? <mark key={index} className="rounded-sm bg-raised font-semibold text-fg">{part.text}</mark> : part.text));
}

const WHERE: Record<Found["where"], string> = { title: "Title", description: "In the description", comment: "In a comment" };

export function Palette({ onClose }: { onClose: () => void }): ReactNode {
  const { store, state, ui } = useApp();
  const route = useRoute();
  const viewer = useViewer();
  const { chats: chatList } = useChats(store.chat);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [offset, setOffset] = useState(0);
  const [further, setFurther] = useState<Further | null>(null);
  const views = useViews(store.views);
  const ordered = useOrderedProjects();
  const [making, setMaking] = useState(false);
  const allowed = useAllowed(further?.task.projectId ?? undefined);
  const assign = useAssign();
  useEffect(() => {
    if (state.skills === null && rightsOf(state.workspace?.role).write) void store.loadSkills();
  }, [store]);
  const ask = (what: Further["what"], of: Task): void => {
    setFurther({ what, task: of });
    setQuery("");
    setCursor(0);
  };
  const typed = query.trim().slice(0, 200);
  const mode = typed.startsWith(">") ? "commands" : typed.startsWith("#") ? "tasks" : typed.startsWith("@") ? "people" : "all";
  const needle = mode === "all" ? typed : typed.slice(1).trim();
  const searched = further === null && (mode === "all" || mode === "tasks") ? needle : "";
  const w = state.workspace?.id ?? "";

  useEffect(() => {
    if (searched === "") return setAnswer(null);
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      store.client.search(w, { q: searched, offset }, abort.signal).then(
        (found) => {
          if (!abort.signal.aborted) setAnswer((held) => ({ query: searched, tasks: offset > 0 && held?.query === searched ? [...held.tasks, ...found.tasks] : found.tasks, more: found.more, error: null }));
        },
        (cause) => {
          if (abort.signal.aborted) return;
          if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
          const words = ApiError.isApiError(cause) && cause.code === "search_too_slow" ? "The search took too long. Try more of the words." : errorText(cause);
          setAnswer({ query: searched, tasks: [], more: false, error: words });
        },
      );
    }, WAIT_MS);
    // A newer question cancels the one before it, on its way or waiting.
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [store, w, searched, offset]);

  const writes = rightsOf(state.workspace?.role).write;
  const auto = useAuto();
  useEffect(() => void store.automation.load(), [store]);
  const [papers, setPapers] = useState<{ query: string; docs: FoundDoc[] } | null>(null);
  useEffect(() => {
    if (needle === "" || mode !== "all" || !writes) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      // A failed search of documents leaves the list without them; the task search says what is wrong.
      store.client.docs.search(w, needle, abort.signal).then((found) => !abort.signal.aborted && setPapers({ query: needle, docs: found }), () => {});
    }, WAIT_MS);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [store, w, needle, mode, writes]);

  const task = (one: Task, group: string | null, found?: Found): Entry => ({
    id: one.id,
    group,
    lead: <StatusMark status={one.status} />,
    label: needle !== "" && found?.where !== "comment" ? <Marked text={one.title} query={needle} /> : one.title,
    hint: `${taskKey(one)} · ${statusName(state.statuses, one.status)}`,
    ...(found !== undefined &&
      found.excerpt !== null && {
        excerpt: (
          <>
            {WHERE[found.where]}: <Marked text={found.excerpt} query={needle} />
          </>
        ),
      }),
    run: () => go(href.task(one.id)),
    ...(rightsOf(state.workspace?.role).write && { of: one }),
  });
  const project = (one: (typeof state.projects)[number], group: string): Entry => ({
    id: one.id, group, lead: <ProjectIcon project={one} size={14} />, label: one.name, hint: one.archived ? "Archived project" : "Project", run: () => go(href.project(one.id)),
  });
  const command = (id: string, label: string, icon: typeof Plus, run: () => void, hint = ""): Entry & { name: string } => ({
    id: `cmd:${id}`, group: "Commands", lead: <Icon as={icon} size={14} />, label, name: label, hint, run,
  });

  const here = route.section === "work" && route.page === "task" ? state.tasks.find((one) => one.id === route.id) : undefined;
  const openProject = route.section === "work" && (route.page === "projects" || route.page === "of") ? state.projects.find((one) => one.id === route.id) : undefined;
  // What is open goes with a new task: the task as its parent, or the project.
  const preset = here !== undefined ? { parentId: here.id, ...(here.projectId !== null && { projectId: here.projectId }) } : openProject !== undefined ? { projectId: openProject.id } : {};
  const actions = [
    ...(!writes ? [] : [command("new", "Create a task", SquarePen, () => ui.newTask(openProject === undefined ? undefined : { projectId: openProject.id }), "C")]),
    ...(!writes ? [] : [{ ...command("project", "New project", Plus, () => setMaking(true)), keeps: true as const }]),
    ...(here === undefined
      ? []
      : [
          ...(writes ? [command("sub", `New subtask of ${here.key}`, Plus, () => ui.newTask({ parentId: here.id }))] : []),
          ...(!writes
            ? []
            : ([
                ["status", `Change the status of ${here.key}…`, CircleDot],
                ["priority", `Set the priority of ${here.key}…`, Signal],
                ["assign", `Assign ${here.key} to…`, UserRound],
              ] as const).map(([what, words, icon]) => ({ ...command(what, words, icon, () => ask(what, here)), keeps: true as const }))),
          command("pin", `${store.views.isPinned({ type: "task", id: here.id }) ? "Unpin" : "Pin"} ${here.key}`, Pin, () => void store.views.togglePin({ type: "task", id: here.id })),
          command("link", `Copy the link to ${here.key}`, Link2, () => copy(shareable(href.task(here.id)), "Link")),
        ]),
    ...(openProject === undefined
      ? []
      : [
          command("of", `Tasks of ${openProject.name}`, LayoutGrid, () => go(href.projectTasks(openProject.id))),
          command("project-link", `Copy link to ${openProject.name}`, Link2, () => copy(shareable(href.project(openProject.id)), "Link")),
        ]),
  ];
  const places = [
    command("all", "Go to all tasks", LayoutGrid, () => go(href.board)),
    command("mine", "Go to my tasks", LayoutGrid, () => go(href.mine())),
    command("views", "Manage views", LayoutGrid, () => go(href.page("work", "saved"))),
    command("projects", "Go to projects", FolderClosed, () => go(href.page("work", "projects"))),
    command("team", "Go to the team", Users, () => go(href.section("team"))),
    ...(writes ? [command("docs", "Go to documents", FileText, () => go(href.section("docs")))] : []),
    ...(writes
      ? [
          command("automation", "Go to autopilots", Repeat, () => go(href.section("automations"))),
          command("autopilot", "New autopilot", Plus, () => go(href.page("automations", "new"))),
        ]
      : []),
    command("settings", "Go to settings", Settings, () => go(href.section("settings"))),
    ...(writes ? [command("agent", "New agent", Plus, () => ui.newAgent()), ...(state.mayCreate ? [command("workspace", "New workspace", Plus, () => ui.newWorkspace())] : [])] : []),
    ...sectionsFor(viewer).map((one) => command(`settings:${one.id}`, `Settings: ${one.label}`, SECTION_ICON[one.id], () => go(href.setting(one.id)))),
    command("keys", "Keyboard shortcuts", Keyboard, () => ui.help()),
    ...(writes
      ? [
          command("skills", "Go to skills", Sparkles, () => go(href.page("team", "skills"))),
          command("apps", "Go to apps", Plug, () => go(href.apps)),
          command("runtimes", "Go to runtimes", Cpu, () => go(href.page("team", "runtimes"))),
          command("analytics", "Go to analytics", BarChart3, () => go(href.analytics())),
          command("wakeups", "Go to wake-ups", AlarmClock, () => go(href.page("automations", "wakeups"))),
        ]
      : []),
    ...(views.views ?? []).map((one) => command(`view:${one.id}`, `View: ${one.name}`, LayoutGrid, () => go(href.page("work", `views/${one.id}`)))),
    ...(writes ? (state.skills ?? []).map((one) => command(`skill:${one.id}`, `Skill: ${one.name}`, Sparkles, () => go(href.page("team", `skills/${one.id}`)))) : []),
    ...state.workspaces.filter((one) => one.id !== state.workspace?.id).map((one) => command(`ws:${one.id}`, `Switch to ${one.name}`, LayoutGrid, () => go(href.workspace(one.slug)))),
  ];
  const people = [
    ...state.members.map((one) => {
      const name = one.name || one.email || "Somebody";
      return { id: one.userId, group: "People", name, lead: <PersonAvatar name={name} size={20} />, label: name, hint: "Person", run: () => go(href.person(one.userId)) };
    }),
    ...state.squads.map((one) => ({
      id: one.id, group: "Squads", name: one.name, lead: <SquadMark size={20} />, label: one.name, hint: "Squad", run: () => go(href.squad(one.id)),
    })),
    ...state.agents.filter((one) => !one.archived).map((one) => ({
      id: one.id, group: "Agents", name: one.name, lead: <AgentAvatar agent={one} size={20} />, label: one.name, hint: "Agent", run: () => go(writes ? href.agent(one.id) : href.section("team")),
    })),
  ];

  const current = answer?.query === searched ? answer : null;
  const results = current?.tasks ?? [];

  const recent = (): Entry[] => {
    const docs = store.docs.get().docs;
    return readRecent(window.localStorage, w)
      .flatMap((one): Entry[] => {
        if (one.type === "task") {
          const found = state.tasks.find((other) => other.id === one.id);
          return found === undefined ? [] : [task(found, "Recent")];
        }
        if (one.type === "project") {
          const found = state.projects.find((other) => other.id === one.id);
          return found === undefined || found.archived ? [] : [project(found, "Recent")];
        }
        if (one.type === "doc") {
          const found = docs.find((other) => other.id === one.id);
          return found === undefined ? [] : [{ id: found.id, group: "Recent", lead: <Icon as={FileText} size={14} />, label: titled(found.title), hint: "Document", run: () => go(href.doc(found.id)) }];
        }
        const found = chatList?.find((other) => other.id === one.id);
        return found === undefined ? [] : [{ id: found.id, group: "Recent", lead: <Icon as={MessageSquare} size={14} />, label: titleOf(found), hint: "Chat", run: () => go(href.chat(found.id)) }];
      })
      .slice(0, RECENT);
  };

  const choices = (one: Further): Entry[] => {
    const of = state.tasks.find((held) => held.id === one.task.id) ?? one.task;
    const made = (id: string, label: string, lead: ReactNode, now: boolean, run: () => void): Entry & { name: string } => ({ id, group: null, lead, label, name: label, hint: now ? "Now" : "", run });
    const all =
      one.what === "status"
        ? allowed.map((status) => made(status.key, status.name, <StatusMark status={status.key} />, status.key === of.status, () => ui.change(of, { status: status.key })))
        : one.what === "priority"
          ? (Object.keys(PRIORITY_NAME) as Priority[]).map((value) => made(value, PRIORITY_NAME[value], <PriorityMark priority={value} choice />, value === of.priority, () => void store.patchTask(of.id, { priority: value })))
          : assigneeItems(state.agents.filter((agent) => !agent.archived), state.members, false, true, state.squads).map((item) =>
              made(item.value || "none", item.label, item.adornment ?? <Icon as={UserRound} size={14} />, item.value === assigneeOf(of), () => assign(of, item.value)),
            );
    return typed === "" ? all : byRank(all, (each) => each.name, typed).map((each) => each.one);
  };

  const list = (): Entry[] => {
    if (further !== null) return choices(further);
    if (mode === "commands") return needle === "" ? [...actions, ...places] : byRank([...actions, ...places], (one) => one.name, needle).map((one) => one.one);
    if (mode === "people") return needle === "" ? people.slice(0, 20) : byRank(people, (one) => one.name, needle).slice(0, 20).map((one) => one.one);
    if (needle === "") {
      const seen = recent().filter((entry) => mode !== "tasks" || state.tasks.some((one) => one.id === entry.id));
      const filled = seen.length > 0 ? seen : [...state.tasks].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6).map((one) => task(one, "Recent"));
      return mode === "tasks" ? filled : [...actions, ...filled];
    }
    const parts: Part[] = [];
    const add = (entries: Entry[], best: number): void => {
      if (entries.length > 0) parts.push({ best, entries });
    };
    // A part of a key, such as ABC-11, is found in the list in hand.
    const lower = needle.toLowerCase();
    const keyed = /\d/.test(needle) ? state.tasks.filter((one) => one.key.toLowerCase().includes(lower) && !results.some((hit) => hit.task.id === one.id)).slice(0, 8) : [];
    const score = (one: Task): number => rank(one.key, needle) ?? rank(one.title, needle) ?? 4;
    const hits = [...keyed.map((one) => ({ task: one, found: undefined as Found | undefined })), ...results.map((one) => ({ task: one.task, found: one as Found | undefined }))]
      .map((one) => ({ ...one, rank: score(one.task) }))
      .sort((a, b) => Number(closed(a.task)) - Number(closed(b.task)) || a.rank - b.rank);
    for (const shut of [false, true]) {
      const some = hits.filter((one) => closed(one.task) === shut);
      add(some.map((one) => task(one.task, shut ? "Closed" : "Tasks", one.found)), Math.min(...some.map((one) => one.rank)) + (shut ? 10 : 0));
    }
    if (mode === "all") {
      const projects = rankProjects(ordered, needle).slice(0, 10);
      add(projects.map((one) => project(one.project, "Projects")), projects[0]?.rank ?? 9);
      const pilots = byRank(auto.list ?? [], (one) => one.title, needle).slice(0, 6);
      add(
        pilots.map(({ one }) => ({ id: one.id, group: "Autopilots", lead: <Icon as={Repeat} size={14} />, label: one.title, hint: STATUS_WORD[one.status], run: () => go(href.autopilot(one.id)) })),
        pilots[0]?.rank ?? 9,
      );
      const found = byRank(people, (one) => one.name, needle).slice(0, 6);
      const kinds = ["People", "Squads", "Agents"];
      add(found.map((one) => one.one).sort((a, b) => kinds.indexOf(a.group ?? "") - kinds.indexOf(b.group ?? "")), found[0]?.rank ?? 9);
      const docs = papers?.query === needle ? papers.docs : [];
      add(
        docs.map((doc) => ({
          id: doc.id, group: "Documents", lead: <Icon as={FileText} size={14} />, label: titled(doc.title), hint: "Document",
          ...(doc.excerpt !== null && { excerpt: <Marked text={doc.excerpt} query={needle} /> }),
          run: () => go(href.doc(doc.id)),
        })),
        docs.length > 0 ? Math.min(...docs.map((doc) => rank(doc.title, needle) ?? 4)) : 9,
      );
      const commands = byRank([...actions, ...places], (one) => one.name, needle);
      add(commands.map((one) => one.one), commands[0]?.rank ?? 9);
      const settings = searchSettings(needle, viewer, state.workspace?.name ?? "Workspace").filter((hit) => hit.setting !== null).slice(0, 6);
      add(
        settings.map((hit) => ({ id: `set:${hit.section}/${hit.setting}`, group: "Settings", lead: <Icon as={SECTION_ICON[hit.section]} size={14} />, label: hit.title, hint: hit.path, run: () => openSetting(hit) })),
        rank(settings[0]?.title ?? "", needle) ?? 8,
      );
      const chats = byRank(chatList ?? [], (one) => titleOf(one), needle).slice(0, 5);
      add(
        chats.map(({ one }) => ({ id: one.id, group: "Chats", lead: <Icon as={Search} size={14} />, label: titleOf(one), hint: "Chat", run: () => go(href.chat(one.id)) })),
        chats[0]?.rank ?? 9,
      );
    }
    const sorted = parts.sort((a, b) => a.best - b.best).flatMap((one) => one.entries);
    const make: Entry[] = writes ? [{ id: "new-with", group: null, lead: <Icon as={Plus} size={14} />, label: `New task: ${needle}`, hint: "", run: () => ui.newTask({ title: needle, ...preset }) }] : [];
    return [...sorted, ...make];
  };
  const found = list();
  const choose = (entry: Entry | undefined): void => {
    if (entry === undefined) return;
    if (entry.keeps) return entry.run();
    onClose();
    entry.run();
  };
  const at = Math.min(cursor, Math.max(0, found.length - 1));
  if (making) return <NewProject onClose={onClose} />;
  return (
    <Modal title="Search" onClose={onClose}>
      <input
        autoFocus
        value={query}
        maxLength={200}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
          setOffset(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Backspace" && query === "" && further !== null) setFurther(null);
          else if (event.key === "ArrowDown") setCursor(Math.min(found.length - 1, at + 1));
          else if (event.key === "ArrowUp") setCursor(Math.max(0, at - 1));
          else if (event.key === "Enter") choose(found[at]);
          else return;
          event.preventDefault();
          window.requestAnimationFrame(() => document.querySelector("[data-cursor]")?.scrollIntoView({ block: "nearest" }));
        }}
        aria-label="Search tasks and commands"
        aria-activedescendant={found[at] === undefined ? undefined : `palette-${found[at].id}`}
        aria-controls="palette-list"
        placeholder={further === null ? "Search, or > commands, # tasks, @ people" : `${further.task.key}: ${further.what === "assign" ? "assign to…" : `${further.what}…`}`}
        className={`w-full ${FIELD}`}
      />
      <ul id="palette-list" className="mt-2">
        {found.map((entry, index) => (
          <li key={entry.id}>
            {entry.group !== null && entry.group !== found[index - 1]?.group && <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>{entry.group}</p>}
            <div className="flex items-center gap-1">
            <button id={`palette-${entry.id}`} data-cursor={index === at ? "" : undefined} type="button" onClick={() => choose(entry)} className={`${menuRow("center")} ${index === at ? "bg-raised" : "hover:bg-raised"}`}>
              {entry.lead}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{entry.label}</span>
                {entry.excerpt !== undefined && <span className="line-clamp-2 text-2xs text-muted wrap-anywhere">{entry.excerpt}</span>}
              </span>
              <span className="shrink-0 text-2xs text-faint">{entry.hint}</span>
            </button>
            {entry.of !== undefined && <IconButton icon={UserRound} label={`Assign ${entry.of.key} to…`} size="sm" onClick={() => ask("assign", entry.of!)} />}
            </div>
          </li>
        ))}
      </ul>
      {further === null && searched !== "" && current === null && (
        <p role="status" className="flex items-center justify-center gap-2 py-4 text-sm text-muted">
          <Spinner /> Searching…
        </p>
      )}
      {current?.error != null && <p role="alert" className="py-4 text-center text-sm text-danger">{current.error}</p>}
      {needle !== "" && (searched === "" || (current !== null && current.error === null)) && found.filter((one) => one.id !== "new-with").length === 0 && (
        <p className="py-4 text-center text-sm text-muted">Nothing matches.</p>
      )}
      {current?.more === true && (
        <Button size="sm" tone="ghost" onClick={() => setOffset(results.length)}>
          Show more
        </Button>
      )}
      <p className="mt-3 text-2xs text-faint">Arrows to move, Enter to open, Escape to close.</p>
    </Modal>
  );
}
