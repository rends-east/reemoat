import { hinted } from "../shortcuts";
import { Button as KitButton } from "@reemoat/ui";
import { Segments } from "@reemoat/ui";
import { effectiveDefinition, type FilterField, type PropField, type ViewDefinition, type ViewPlace, type ViewQualifier, type ViewScope } from "@reemoat/protocol";
import { propertyOf } from "../properties/model";
import { BookmarkPlus, ListChecks, ListFilter, Pencil, Pin, PinOff, SlidersHorizontal, SquarePen, Trash2 } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from "react";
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
import { ProjectFrame, ProjectGone } from "../projects/ProjectFrame";
import { PageHeader } from "../shell/PageHeader";
import { arranged } from "./arrange";
import { useViews } from "./box";
import { LooksContext, useApplied, useLooksValue } from "./context";
import { DisplayMenu, LAYOUT_NAME, type ViewRow } from "./DisplayMenu";
import { conditionCount, fieldName, ruleWords, trimmed, withRule } from "./filter";
import { FilterMenu, type FilterAt } from "./FilterMenu";
import { FilterChip } from "../../ui/kit/FilterChip";
import { Gantt } from "./Gantt";
import { Lanes } from "./Lanes";
import { List } from "./List";
import { BUILTIN, BUILTIN_NAME, builtinDefinition, builtinPlace, isBuiltin, type Builtin } from "./places";
import { useSelection } from "./selection";
import { Table } from "./Table";
import { FirstSteps } from "./FirstSteps";
import { TaskPreview } from "./TaskPreview";

export type Place = { kind: "view"; id: string } | { kind: "mine"; tab: string | null } | { kind: "project"; id: string };

const EMPTY = { assigned: "Nothing is assigned to you.", created: "You have not made a task yet.", involved: "Your agents have no tasks.", any: "Nothing here is yours yet." } as const;
const TABS = ["assigned", "created", "involved", "any"] as const;
const TAB_NAME: Record<(typeof TABS)[number], string> = { assigned: "Assigned", created: "Created", involved: "My agents", any: "All mine" };

interface Held {
  title: string;
  /** Null for a saved view not there. */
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
  const tab = place.kind === "mine" ? (TABS.find((one) => one === place.tab) ?? "assigned") : null;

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
        {views.views === null ? <p className="p-4 text-sm text-muted">Loading…</p> : <Blank title="No such view" text="It was deleted, or it is not shared with you."><Button size="sm" onClick={() => go(href.board)}>Open all tasks</Button></Blank>}
      </>
    );
  }
  return (
    <LooksContext.Provider value={{ ...base, unnamed: held.definition.group === "project" ? true : held.place.projectId ?? undefined, cardFields: held.definition.card.flatMap((id) => (id === held.definition!.group ? [] : (propertyOf(state.properties, id) ?? []))) }}>
      <Shown key={`${state.workspace?.id}:${place.kind}:${place.kind === "mine" ? "" : place.id}`} place={place} tab={tab} held={held as Held & { definition: ViewDefinition }} saved={saved?.id} />
    </LooksContext.Provider>
  );
}

/** A project's board has the columns of its process, in its order; one with tasks outside it stays. */
function processColumns<T extends { key: string; tasks: unknown[] }>(groups: T[], allowed: readonly { key: string }[]): T[] {
  const at = (key: string): number => {
    const found = allowed.findIndex((one) => one.key === key);
    return found < 0 ? allowed.length : found;
  };
  return groups.filter((one) => one.tasks.length > 0 || at(one.key) < allowed.length).sort((a, b) => at(a.key) - at(b.key));
}

function Shown({ place, tab, held, saved }: { place: Place; tab: string | null; held: Held & { definition: ViewDefinition }; saved: string | undefined }): ReactNode {
  const { store, ui, state } = useApp();
  const views = useViews(store.views);
  const phone = usePhone();
  const writes = rightsOf(state.workspace?.role).write;
  const [menu, setMenu] = useState<"display" | "save" | "rename" | null>(null);
  const [filtering, setFiltering] = useState<FilterAt | null>(null);
  const funnel = useRef<HTMLButtonElement | null>(null);
  const chipAt = useRef(0);
  const sliders = useRef<HTMLButtonElement | null>(null);
  const definition = held.definition;
  // The menus follow at once; the thousands of tasks a moment later.
  // A group or a sort by a property that is gone is drawn as the fallback and kept as written.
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
    const shown = applied.groups.filter((one) => one.hidden !== true);
    return place.kind === "project" && drawn.group === "status" ? processColumns(shown, allowed) : shown;
  }, [applied, drawn.layout, drawn.hidden, drawn.group, order]);
  const present = useMemo(() => new Set(groups.flatMap((one) => one.tasks.map((task) => task.id))), [groups]);
  const selectable = drawn.layout === "board" || drawn.layout === "list" || drawn.layout === "lanes";
  const selection = useSelection(present, writes && selectable);
  const conditions = conditionCount(definition.filter);
  const route = useRoute();
  const preset = presetOf(route, views.views, state.projects);
  const [adding, setAdding] = useState(false);
  const project = place.kind === "project" ? state.projects.find((one) => one.id === place.id) : undefined;
  const bare = project !== undefined && !project.archived && writes && !state.tasks.some((task) => task.projectId === project.id);
  const view = saved === undefined ? undefined : views.views?.find((one) => one.id === saved);
  const mayChange = view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
  const changed = saved !== undefined && views.drafts.has(saved);
  const pin = place.kind === "project" ? { type: "project" as const, id: place.id } : null;
  const builtins = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
  const viewName = (id: string): string => (isBuiltin(id) ? BUILTIN_NAME[id] : (views.views?.find((one) => one.id === id)?.name ?? id));
  const current = place.kind === "view" ? place.id : place.kind === "mine" ? "mine" : null;
  const fieldOf = (rule: (typeof definition.filter.rules)[number]): FilterField | PropField => ("rules" in rule ? "status" : rule.field);
  const named = (rule: (typeof definition.filter.rules)[number], index: number): string => ("rules" in rule ? `group:${index}` : `field:${rule.field}`);
  const ghost = filtering !== null && filtering.field !== null && filtering.field !== "advanced" && !definition.filter.rules.some((rule) => !("rules" in rule) && rule.field === filtering.field) ? filtering.field : null;
  const chips: { key: string; index: number; field: FilterField | PropField; rule: (typeof definition.filter.rules)[number] | null }[] = definition.filter.rules.map((rule, index) => ({ key: named(rule, index), index, field: fieldOf(rule), rule }));
  if (ghost !== null) chips.splice(Math.min(chipAt.current, chips.length), 0, { key: `field:${ghost}`, index: -1, field: ghost, rule: null });
  const viewRows: ViewRow[] = [
    ...(writes ? [{ label: "Save as a view…", icon: BookmarkPlus, onPick: () => setMenu("save") }] : []),
    ...(mayChange ? [{ label: "Rename or share…", icon: Pencil, onPick: () => setMenu("rename") }] : []),
    ...(pin === null ? [] : [{ label: store.views.isPinned(pin) ? "Unpin" : "Pin to the side panel", icon: store.views.isPinned(pin) ? PinOff : Pin, onPick: () => void store.views.togglePin(pin) }]),
    ...(writes && selectable ? [{ label: "Select tasks", icon: ListChecks, onPick: selection.start }] : []),
    ...(mayChange ? [{ label: "Delete view", icon: Trash2, danger: true, onPick: () => void store.views.remove(view.id).then((done) => done && go(href.board)) }] : []),
  ];
  const changeDrawn = (next: ViewDefinition): void =>
    held.change({ ...next, ...(next.group === effective.group && { group: definition.group }), ...(next.sort === effective.sort && { sort: definition.sort }) });
  const props: LayoutProps = { groups, definition: drawn, selection, change: changeDrawn, writes, preset };

  const funnelButton = <IconButton ref={funnel} icon={ListFilter} label="Filter" size={phone ? "bar" : "nav"} active={conditions > 0} haspopup="menu" expanded={filtering !== null} onClick={() => setFiltering(filtering === null ? { anchor: funnel, field: null } : null)} />;
  const displayButton = <IconButton ref={sliders} icon={SlidersHorizontal} label={`Display: ${LAYOUT_NAME[definition.layout]}`} size={phone ? "bar" : "nav"} haspopup="dialog" expanded={menu === "display"} onClick={() => setMenu(menu === "display" ? null : "display")} />;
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
        {writes && <IconButton icon={SquarePen} label="New task" title={hinted("New task", "newTask")} size={phone ? "bar" : "nav"} onClick={() => ui.newTask(preset)} />}
      </PageHeader>
    );
  const body = (
    <>
      {place.kind === "mine" && (
        <div className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto overscroll-x-contain border-b border-edge px-3 py-1.5">
          <Segments label="Mine" items={TABS.map((one) => ({ value: one, label: TAB_NAME[one] }))} value={tab ?? "assigned"} onChange={(next) => go(href.mine(next))} />
        </div>
      )}
      {(definition.filter.rules.length > 0 || changed || ghost !== null) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-edge px-3 py-1.5">
          {chips.map((chip) => {
            const rule = chip.rule;
            const named = { members: state.members, agents: state.agents, projects: state.projects, labels: state.labels, properties: state.properties };
            const words = rule === null ? `${fieldName(chip.field, named)}: nothing chosen` : ruleWords(rule, named);
            return (
              <FilterChip
                key={chip.key}
                words={words}
                empty={rule === null}
                onOpen={(anchor) => { chipAt.current = chip.index; setFiltering({ anchor: { current: anchor }, field: rule !== null && "rules" in rule ? "advanced" : chip.field }); }}
                onRemove={() => held.change({ ...definition, filter: withRule(definition.filter, chip.index, null) })}
              />
            );
          })}
          {definition.filter.rules.length > 1 && definition.filter.match === "any" && <span className="text-2xs text-muted">matching any</span>}
          {definition.filter.rules.length > 0 && <Button size="sm" tone="ghost" onClick={held.reset}>Reset</Button>}
          {changed && view !== undefined && (
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <span role="status" className="text-xs text-muted">{views.conflict === view.id ? "Changed by somebody else." : "View changed."}</span>
              {mayChange && <KitButton kind="secondary" onClick={() => void store.views.patch(view.id, { definition: { ...definition, filter: trimmed(definition.filter) } })}>Save</KitButton>}
              <KitButton kind="quiet" onClick={() => store.views.draft(view.id, null)}>Discard</KitButton>
            </span>
          )}
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col">
      {state.tasks.length === 0 || bare || (conditions === 0 && tab === null && applied.tasks.length === 0) ? (
        <>
          <Blank title="No tasks yet" text={writes || project !== undefined ? "" : "Tasks of the projects shared with you appear here."}>
            {writes && project?.archived !== true && <Button size="sm" tone="primary" onClick={() => ui.newTask(preset)}>New task</Button>}
            {writes && project !== undefined && !project.archived && <Button size="sm" tone="ghost" onClick={() => setAdding(true)}>Add existing tasks…</Button>}
          </Blank>
          {writes && project === undefined && state.tasks.length === 0 && <FirstSteps />}
        </>
      ) : applied.tasks.length === 0 ? (
        <Blank title={conditions === 0 && tab !== null ? EMPTY[tab as keyof typeof EMPTY] ?? "Nothing matches" : "Nothing matches"} text={conditions > 0 ? "The filters leave no task here." : ""}>
          {conditions > 0 && <Button size="sm" onClick={held.reset}>Reset filters</Button>}
        </Blank>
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
      </div>
      <TaskPreview />
      </div>

      {selection.chosen !== null && (
        <SelectBar chosen={groups.flatMap((one) => one.tasks.filter((task) => selection.chosen!.has(task.id)))} shown={selection.order.current().length} onAll={() => selection.add(selection.order.current())} onDone={selection.done} />
      )}
      {filtering !== null && <FilterMenu at={filtering} filter={definition.filter} change={(filter) => held.change({ ...definition, filter })} onClose={() => setFiltering(null)} />}
      {menu === "display" && <DisplayMenu anchor={sliders} definition={definition} change={held.change} onClose={() => setMenu(null)} rows={viewRows} />}
      {menu === "save" && <NameView title="Save as a view" held={held} tab={tab} place={place} onClose={() => setMenu(null)} />}
      {menu === "rename" && view !== undefined && <RenameView id={view.id} name={view.name} shared={view.visibility === "workspace"} mine={view.scope === "my"} onClose={() => setMenu(null)} />}
      {adding && project !== undefined && <AddTasks project={project} onClose={() => setAdding(false)} />}
    </>
  );
  return project === undefined ? (
    <>
      {head}
      {body}
    </>
  ) : (
    <ProjectFrame
      project={project}
      tab="tasks"
      tools={
        <>
          {funnelButton}
          {displayButton}
        </>
      }
    >
      {body}
    </ProjectFrame>
  );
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

function Blank({ title, text, children }: { title: string; text: string; children?: ReactNode }): ReactNode {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      {text !== "" && <p className="max-w-sm text-sm text-muted">{text}</p>}
      {children}
    </div>
  );
}
