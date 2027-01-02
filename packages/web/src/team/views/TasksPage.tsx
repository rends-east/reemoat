import { Empty, FunnelButton, Button as KitButton, Tabs, Bin } from "@reemoat/ui";
import { effectiveDefinition, type ViewDefinition, type ViewPlace, type ViewQualifier, type ViewScope } from "@reemoat/protocol";
import { propertyOf } from "../properties/model";
import { Bell, BookmarkPlus, ListChecks, Pencil, Pin, PinOff, SlidersHorizontal, SquarePen, ArrowLeft, X } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button, Dropdown, FIELD, IconButton } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { Board, type LayoutProps } from "../board/Board";
import { SelectBar } from "../board/SelectBar";
import { useApp } from "../context";
import { useAllowed } from "../processes/hooks";
import { usePhone } from "../hooks";
import { Modal } from "../parts";
import { rightsOf } from "../roles";
import { go, href, useRoute } from "../route";
import { presetOf } from "../board/here";
import { AddTasks } from "../projects/AddTasks";
import { ProjectGone, ProjectTools } from "../projects/ProjectFrame";
import { PageHeader } from "../shell/PageHeader";
import { arranged } from "./arrange";
import { isActive, type Agent, type Task } from "../types";
import { startBar } from "../agents/model";
import { TaskPopover } from "../task/Ties";
import { useViews } from "./box";
import { LooksContext, useApplied, useLooksValue } from "./context";
import { DisplayMenu, LAYOUT_NAME, type ViewRow } from "./DisplayMenu";
import { changesFrom, conditionCount, tickCount, trimmed } from "./filter";
import { columnOpen } from "./verdict";
import { FilterMenu, type FilterAt } from "./FilterMenu";
import { Gantt } from "./Gantt";
import { Lanes } from "./Lanes";
import { List } from "./List";
import { BUILTIN, BUILTIN_NAME, builtinDefinition, builtinPlace, isBuiltin, type Builtin } from "./places";
import { PixelSea } from "./PixelSea";
import { MenuHolder, useHeldMenus, useSelection } from "./selection";
import { Table } from "./Table";
import { FirstSteps } from "./FirstSteps";
import { TaskPreview } from "./TaskPreview";
import { Scene } from "../scene/Scene";
import { firstOf } from "../first";

export type Place = { kind: "view"; id: string } | { kind: "mine"; tab: string | null } | { kind: "project"; id: string };

const EMPTY = { assigned: "Nothing is assigned to you", created: "You have not made a task yet", involved: "Your agents have no tasks", any: "Nothing here is yours yet", awaited: "Nobody is waiting for you" } as const;
const TABS = ["any", "assigned", "created", "involved", "awaited"] as const;
const TAB_NAME: Record<(typeof TABS)[number], string> = { assigned: "Assigned", created: "Created", involved: "My agents", any: "All mine", awaited: "Waiting for me" };
const MINE: Record<keyof typeof EMPTY, string> = { assigned: "Tasks given to you wait here", created: "Every task you made, in one place", involved: "What your agents are working on", any: "Everything that is yours", awaited: "Nobody is waiting for you" };

interface Held {
  title: string;
  definition: ViewDefinition | null;
  place: ViewPlace;
  scope: ViewScope;
  change(next: ViewDefinition): void;
  reset(): void;
}

export function TasksPage({ place }: { place: Place }): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const base = useLooksValue();
  const project = place.kind === "project" ? state.projects.find((one) => one.id === place.id) : undefined;
  const saved = place.kind === "view" && !isBuiltin(place.id) ? views.views?.find((one) => one.id === place.id) : undefined;
  const tab = place.kind === "mine" ? (TABS.find((one) => one === place.tab) ?? "any") : null;

  const held = ((): Held => {
    if (place.kind === "view" && !isBuiltin(place.id)) {
      const definition = saved === undefined ? null : (views.drafts.get(saved.id) ?? saved.definition);
      return {
        title: saved?.name ?? "View",
        definition,
        place: { scope: saved?.scope ?? "workspace", projectId: saved?.projectId, qualifier: saved?.qualifier },
        scope: saved?.scope ?? "workspace",
        change: (next) => store.views.draft(place.id, next),
        reset: () => definition !== null && store.views.draft(place.id, { ...definition, filter: { match: "all", rules: [] } }),
      };
    }
    const key = place.kind === "project" ? `project:${place.id}` : place.kind === "mine" ? "mine" : place.id;
    const builtin: Builtin | "project" = place.kind === "project" ? "project" : place.kind === "mine" ? "mine" : (place.id as Builtin);
    const definition = store.views.shownAt(key);
    return {
      title: place.kind === "project" ? (project?.name ?? "Project") : place.kind === "mine" ? "My tasks" : BUILTIN_NAME[place.id as Builtin],
      definition,
      place: place.kind === "project" ? { scope: "project", projectId: place.id } : place.kind === "mine" ? { scope: "my", qualifier: tab as ViewQualifier } : builtinPlace(builtin as Builtin),
      scope: place.kind === "project" ? "project" : builtin === "mine" ? "my" : "workspace",
      change: (next) => store.views.show(key, next),
      reset: () => store.views.show(key, { ...definition, filter: builtinDefinition(builtin).filter }),
    };
  })();

  if (place.kind === "project" && project === undefined) return <ProjectGone />;
  if (held.definition === null) {
    return (
      <>
        <PageHeader title="View" />
        {views.views === null ? <p className="p-4 text-sm text-muted">Loading…</p> : <Empty page inset act={{ icon: ArrowLeft, label: "Go to all tasks", onPress: () => go(href.board), fill: true }}>This view was deleted, or it is not shared with you</Empty>}
      </>
    );
  }
  return (
    <LooksContext.Provider value={{ ...base, unnamed: held.definition.group === "project" ? true : held.place.projectId ?? undefined, cardFields: held.definition.card.flatMap((id) => (id === held.definition!.group ? [] : (propertyOf(state.properties, id) ?? []))) }}>
      <Shown key={`${state.workspace?.id}:${place.kind}:${place.kind === "mine" ? "" : place.id}`} place={place} tab={tab} held={held as Held & { definition: ViewDefinition }} saved={saved?.id} />
    </LooksContext.Provider>
  );
}

function processColumns<T extends { key: string; tasks: unknown[] }>(groups: T[], allowed: readonly { key: string }[]): T[] {
  const at = (key: string): number => {
    const found = allowed.findIndex((one) => one.key === key);
    return found < 0 ? allowed.length : found;
  };
  return groups.filter((one) => one.tasks.length > 0 || at(one.key) < allowed.length).sort((a, b) => at(a.key) - at(b.key));
}

function chosenTasks(ids: ReadonlySet<string>, groups: readonly { tasks: readonly Task[] }[], all: readonly Task[]): Task[] {
  const drawn = [...new Map(groups.flatMap((one) => one.tasks.filter((task) => ids.has(task.id))).map((task) => [task.id, task])).values()];
  const seen = new Set(drawn.map((task) => task.id));
  return [...drawn, ...all.filter((task) => ids.has(task.id) && !seen.has(task.id))];
}

function Shown({ place, tab, held, saved }: { place: Place; tab: string | null; held: Held & { definition: ViewDefinition }; saved: string | undefined }): ReactNode {
  const { store, ui, state } = useApp();
  const views = useViews(store.views);
  const phone = usePhone();
  const writes = rightsOf(state.workspace?.role).write;
  const [menu, setMenu] = useState<"display" | "save" | "rename" | null>(null);
  const [filtering, setFiltering] = useState<FilterAt | null>(null);
  const funnel = useRef<HTMLButtonElement | null>(null);
  const sliders = useRef<HTMLButtonElement | null>(null);
  const definition = held.definition;
  const effective = useMemo(() => effectiveDefinition(definition, state.properties), [definition, state.properties]);
  const drawn = useDeferredValue(effective);
  const { applied } = useApplied(drawn, held.place);
  const allowed = useAllowed(place.kind === "project" ? place.id : null);
  const order = allowed.map((one) => one.key).join();
  const groups = useMemo(() => {
    if (drawn.layout === "lanes") {
      const hidden = new Set(drawn.hidden);
      return applied.groups.flatMap((one) => {
        const tasks = one.tasks.filter((task) => !hidden.has(task.status));
        return tasks.length === 0 ? [] : [{ ...one, tasks }];
      });
    }
    const shown = applied.groups.filter((one) => one.hidden !== true && columnOpen(drawn.filter, drawn.group, one.key));
    if (tab === "awaited") return shown.filter((one) => one.tasks.length > 0);
    return place.kind === "project" && drawn.group === "status" ? processColumns(shown, allowed) : shown;
  }, [applied, drawn.layout, drawn.hidden, drawn.group, drawn.filter, order, tab]);
  const present = useMemo(() => new Set(groups.flatMap((one) => one.tasks.map((task) => task.id))), [groups]);
  const selectable = drawn.layout === "board" || drawn.layout === "list" || drawn.layout === "lanes";
  const menus = useHeldMenus();
  const selection = useSelection(present, writes && selectable, menus.held);
  const conditions = conditionCount(definition.filter);
  const builtIn = saved === undefined && place.kind === "view" && isBuiltin(place.id) ? place.id : null;
  const quiet = builtIn === "working" || builtIn === "subscribed" ? builtIn : null;
  const chosen = builtIn === null ? tickCount(definition.filter) : changesFrom(definition.filter, builtinDefinition(builtIn).filter);
  const route = useRoute();
  const preset = presetOf(route, views.views, state.projects);
  const [adding, setAdding] = useState(false);
  const project = place.kind === "project" ? state.projects.find((one) => one.id === place.id) : undefined;
  const bare = project !== undefined && !project.archived && writes && !state.tasks.some((task) => task.projectId === project.id);
  const view = saved === undefined ? undefined : views.views?.find((one) => one.id === saved);
  const mayChange = view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
  const changed = saved !== undefined && views.drafts.has(saved);
  const pin = place.kind === "project" ? { type: "project" as const, id: place.id } : null;
  const fill = useFill(preset, tab ?? held.place.qualifier ?? null);
  const builtins = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
  const viewName = (id: string): string => (isBuiltin(id) ? BUILTIN_NAME[id] : (views.views?.find((one) => one.id === id)?.name ?? id));
  const current = place.kind === "view" ? place.id : place.kind === "mine" ? "mine" : null;
  const viewRows: ViewRow[] = [
    ...(writes ? [{ label: "Save as a view…", icon: BookmarkPlus, onPick: () => setMenu("save") }] : []),
    ...(mayChange ? [{ label: "Rename or share…", icon: Pencil, onPick: () => setMenu("rename") }] : []),
    ...(pin === null ? [] : [{ label: store.views.isPinned(pin) ? "Unpin" : "Pin to the side panel", icon: store.views.isPinned(pin) ? PinOff : Pin, onPick: () => void store.views.togglePin(pin) }]),
    ...(writes && selectable ? [{ label: "Select tasks", icon: ListChecks, onPick: selection.start }] : []),
    ...(mayChange ? [{ label: "Delete view", icon: Bin, danger: true, onPick: () => void store.views.remove(view.id).then((done) => done && go(href.board)) }] : []),
  ];
  const changeDrawn = (next: ViewDefinition): void =>
    held.change({ ...next, ...(next.group === effective.group && { group: definition.group }), ...(next.sort === effective.sort && { sort: definition.sort }) });
  const props: LayoutProps = { groups, definition: drawn, selection, change: changeDrawn, writes, preset };

  const conflict = view !== undefined && views.conflict === view.id;
  const funnelButton = (
    <FunnelButton ref={funnel} count={chosen} size={phone ? "md" : "sm"} expanded={filtering !== null} onClick={() => setFiltering(filtering === null ? { anchor: funnel } : null)} {...(!changed && { onReset: held.reset })}>
      {changed && view !== undefined && (
        <>
          {mayChange && <KitButton size="sm" kind="secondary" {...(conflict && { title: "Changed by somebody else." })} onClick={() => void store.views.patch(view.id, { definition: { ...definition, filter: trimmed(definition.filter) } })}>Save</KitButton>}
          <KitButton size="sm" kind="quiet" onClick={() => store.views.draft(view.id, null)}>Discard</KitButton>
        </>
      )}
      <span role="status" className={conflict && changed ? "text-xs whitespace-nowrap text-muted" : "sr-only"}>{!changed ? "" : conflict ? "Changed by somebody else." : "View changed."}</span>
    </FunnelButton>
  );
  const displayButton = <IconButton ref={sliders} icon={SlidersHorizontal} label={`Display: ${LAYOUT_NAME[definition.layout]}`} size={phone ? "bar" : "nav"} haspopup="menu" expanded={menu === "display"} onClick={() => setMenu(menu === "display" ? null : "display")} />;
  const head =
    project !== undefined ? null : (
      <PageHeader
        title={
          <>
            {current === null ? (
              <span className="truncate text-sm font-semibold">{held.title}</span>
            ) : (
              <Dropdown
                variant="chip"
                label="View"
                items={builtins.map((id) => ({ value: id, label: viewName(id) }))}
                value={current}
                onChange={(id) => go(id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id))}
                trigger={<span className="truncate text-sm font-semibold text-fg">{held.title}</span>}
              />
            )}
            {funnelButton}
          </>
        }
      >
        {displayButton}
        {writes && <IconButton icon={SquarePen} label="New task" shortcut="newTask" size={phone ? "bar" : "nav"} onClick={() => ui.newTask(preset)} />}
      </PageHeader>
    );
  const asked = state.tasks.filter((one) => one.awaits?.includes(state.me?.id ?? "")).length;
  const body = (
    <>
      {place.kind === "mine" && (
        <div data-head-tabs="" className="shrink-0">
          <Tabs label="Mine" inset="title" items={TABS.map((one) => ({ value: one, label: TAB_NAME[one], ...(one === "awaited" && asked > 0 && { count: asked }) }))} value={tab ?? "any"} onChange={(next) => go(href.mine(next))} />
        </div>
      )}
      <div className="flex flex-1 overflow-hidden">
      <div className="relative flex min-w-0 flex-1 flex-col">
      {!menus.held && tab !== null && (tab === "awaited" || state.tasks.length > 0) && conditions === 0 && applied.tasks.length === 0 ? (
        <Empty page inset scene={<PixelSea />}>{EMPTY[tab as keyof typeof EMPTY]}</Empty>
      ) : !menus.held && quiet !== null && chosen === 0 && applied.tasks.length === 0 ? (
        <Empty
          page
          inset
          act={quiet === "working" ? fill.running : fill.followed}
          below={writes && state.tasks.length === 0 && <FirstSteps />}
          scene={quiet === "working" || fill.followed !== undefined ? <Scene name={quiet} {...fill.pressing(quiet === "working" ? fill.running : fill.followed)} /> : state.tasks.length > 0 && <PixelSea />}
        >
          {quiet === "working" ? "Watch your agents at work" : "Follow the tasks you care about"}
        </Empty>
      ) : !menus.held && quiet === null && (state.tasks.length === 0 || bare || (conditions === 0 && applied.tasks.length === 0)) ? (
        <Empty
          page
          inset
          act={writes && project?.archived !== true ? fill.own(project === undefined && tab === null ? "Create your first task" : "Create a task") : undefined}
          more={writes && project !== undefined && !project.archived ? { label: "Add existing tasks…", onPress: () => setAdding(true) } : undefined}
          below={writes && project === undefined && state.tasks.length === 0 && <FirstSteps />}
          scene={writes && project?.archived !== true ? <Scene name={tab === null ? "tasks" : `mine-${tab}`} {...fill.pressing(fill.own("Create a task"))} /> : <PixelSea />}
        >
          {tab !== null ? (writes ? MINE : EMPTY)[tab as keyof typeof EMPTY] : writes && project?.archived !== true ? (project !== undefined ? "Start creating tasks for this project with your agents" : "Start creating tasks with your agents") : project !== undefined ? "No tasks in this project yet" : "There are no tasks yet"}
        </Empty>
      ) : !menus.held && applied.tasks.length === 0 ? (
        <Empty page inset act={chosen > 0 ? { icon: X, label: "Reset filters", fill: true, onPress: held.reset } : undefined}>Nothing matches</Empty>
      ) : drawn.layout === "board" ? (
        <Board key={drawn.group} {...props} />
      ) : drawn.layout === "list" ? (
        <List key={drawn.group} {...props} />
      ) : drawn.layout === "table" ? (
        <Table key={drawn.group} {...props} marks={state.marks} />
      ) : drawn.layout === "lanes" ? (
        <Lanes key={drawn.group} {...props} />
      ) : (
        <Gantt {...props} />
      )}
      {writes && project === undefined && !bare && state.tasks.length > 0 && applied.tasks.length > 0 && <FirstSteps over />}
      </div>
      <TaskPreview />
      </div>

      {selection.chosen !== null && (
        <SelectBar chosen={chosenTasks(selection.chosen, groups, state.tasks)} shown={new Set(selection.order.current()).size} onAll={() => selection.add(selection.order.current())} onDone={selection.done} />
      )}
      {filtering !== null && <FilterMenu at={filtering} filter={definition.filter} change={(filter) => held.change({ ...definition, filter })} onReset={held.reset} changes={chosen} onClose={() => setFiltering(null)} />}
      {menu === "display" && <DisplayMenu anchor={sliders} definition={definition} change={held.change} onClose={() => setMenu(null)} rows={viewRows} />}
      {menu === "save" && <NameView title="Save as a view" held={held} tab={tab} place={place} onClose={() => setMenu(null)} />}
      {menu === "rename" && view !== undefined && <RenameView id={view.id} name={view.name} shared={view.visibility === "workspace"} mine={view.scope === "my"} onClose={() => setMenu(null)} />}
      {fill.layers}
      {adding && project !== undefined && <AddTasks project={project} onClose={() => setAdding(false)} />}
    </>
  );
  return (
    <MenuHolder value={menus.hold}>
      {project === undefined ? (
        head
      ) : (
        <ProjectTools>
          {funnelButton}
          {displayButton}
        </ProjectTools>
      )}
      {body}
    </MenuHolder>
  );
}

type EmptyAct = NonNullable<ComponentProps<typeof Empty>["act"]> & { onPress: () => void };

function useFill(preset: { projectId?: string }, whose: string | null): { own: (label: string) => EmptyAct; running: EmptyAct | undefined; followed: EmptyAct | undefined; pressing: (act: EmptyAct | undefined) => { onPress?: () => void }; layers: ReactNode } {
  const { store, ui, state } = useApp();
  const { subscribed } = useViews(store.views);
  const [finding, setFinding] = useState(false);
  const finder = useRef<HTMLButtonElement | null>(null);
  const writes = rightsOf(state.workspace?.role).write;
  const me = state.me?.id;
  const owned = new Set(state.machines.filter((one) => one.mine).map((one) => one.id));
  const startable = state.agents.filter((one) => one.archived !== true && startBar(one) === null);
  const yours = startable.filter((one) => owned.has(one.machineId));
  const busy = (id: string): boolean => state.tasks.some((task) => task.run !== null && isActive(task.run) && task.run.agentId === id);
  const lastOf = (pool: readonly Agent[]): Agent | undefined => {
    const used = [...state.tasks].sort((a, b) => b.createdAt - a.createdAt).find((task) => pool.some((one) => one.id === task.agentId));
    return pool.find((one) => one.id === used?.agentId) ?? pool[0];
  };
  const plain = (label: string): EmptyAct => ({ icon: SquarePen, label, shortcut: "newTask", onPress: () => ui.newTask(preset) });
  const with_ = (label: string, more: { agentId?: string; personId?: string; status?: "todo" }): EmptyAct => ({ icon: SquarePen, label, onPress: () => ui.newTask({ ...preset, ...more }) });
  const own = (label: string): EmptyAct => {
    if ((whose === "assigned" || whose === "any" || whose === "members") && me !== undefined) return with_("Create a task for yourself", { personId: me });
    if (whose !== "involved" && whose !== "agents") return plain(label);
    const agent = lastOf(whose === "involved" ? yours : startable);
    return with_(whose === "involved" ? (firstOf("involved", { writes, agents: state.agents.length, tasks: state.tasks.length }).button ?? "") : "Give an agent a task", agent === undefined ? {} : { agentId: agent.id });
  };
  const free = startable.filter((one) => one.online && !busy(one.id));
  const runner = lastOf(free.filter((one) => owned.has(one.machineId))) ?? lastOf(free) ?? lastOf(startable);
  const facts = { writes, agents: state.agents.length, tasks: state.tasks.length };
  const working = firstOf("working", facts).button;
  const follow = firstOf("subscribed", facts).button;
  const running: EmptyAct | undefined = working === null ? undefined : with_(working, { ...(runner !== undefined && { agentId: runner.id }), status: "todo" });
  const followed: EmptyAct | undefined = follow === null ? undefined : { icon: Bell, label: follow, ref: finder, haspopup: "dialog", expanded: finding, onPress: () => setFinding(!finding) };
  return {
    own,
    running,
    followed,
    pressing: (act) => (act === undefined ? {} : { onPress: act.onPress }),
    layers: (
      <>
        {finding && <TaskPopover anchor={finder} label="Follow a task" without={new Set(subscribed)} onPick={(task) => void store.box.subscription(task.id, "subscribe")} {...(writes && { make: () => ui.newTask(preset) })} onClose={() => setFinding(false)} />}
      </>
    ),
  };
}

function NameForm({ title, action, initial, shared, mine, onSave, onClose }: {
  title: string;
  action: string;
  initial: string;
  shared: boolean;
  mine: boolean;
  onSave: (name: string, visibility: "private" | "workspace") => Promise<boolean>;
  onClose: () => void;
}): ReactNode {
  const [name, setName] = useState(initial);
  const [share, setShare] = useState(shared);
  const [busy, setBusy] = useState(false);
  const off = busy || name.trim() === "";
  const save = async (): Promise<void> => {
    if (off) return;
    setBusy(true);
    const done = await onSave(name.trim(), share && !mine ? "workspace" : "private");
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Modal title={title} onClose={onClose} footer={<Button size="sm" tone="finish" disabled={off} onClick={() => void save()}>{action}</Button>}>
      <label className="flex flex-col gap-1 text-xs font-medium">
        Name
        <input autoFocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => void (event.key === "Enter" && save())} className={FIELD} />
      </label>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
        <input type="checkbox" className={CHECKBOX} checked={share && !mine} disabled={mine} onChange={(event) => setShare(event.target.checked)} />
        Share with the workspace
      </label>
      {mine && <p className="text-xs text-muted">A view of your own tasks is yours alone.</p>}
    </Modal>
  );
}

function NameView({ title, held, tab, place, onClose }: { title: string; held: Held & { definition: ViewDefinition }; tab: string | null; place: Place; onClose: () => void }): ReactNode {
  const { store } = useApp();
  return (
    <NameForm
      title={title}
      action="Save"
      initial=""
      shared={false}
      mine={held.scope === "my"}
      onClose={onClose}
      onSave={async (name, visibility) => {
        const projectId = held.place.projectId ?? (place.kind === "project" ? place.id : undefined);
        const qualifier = held.scope === "my" ? ((tab ?? held.place.qualifier ?? "any") as ViewQualifier) : (held.place.qualifier ?? undefined);
        const made = await store.views.create({
          name, visibility, scope: held.scope, definition: { ...held.definition, filter: trimmed(held.definition.filter) },
          ...(held.scope === "project" && projectId != null && { projectId }), ...(qualifier !== undefined && { qualifier }),
        });
        if (made !== null) go(href.view(made.id));
        return made !== null;
      }}
    />
  );
}

export function RenameView({ id, name, shared, mine, onClose }: { id: string; name: string; shared: boolean; mine: boolean; onClose: () => void }): ReactNode {
  const { store } = useApp();
  return <NameForm title="Rename or share" action="Save" initial={name} shared={shared} mine={mine} onClose={onClose} onSave={(next, visibility) => store.views.patch(id, { name: next, visibility })} />;
}
