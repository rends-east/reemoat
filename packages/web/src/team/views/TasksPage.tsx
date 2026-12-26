import type { ViewDefinition, ViewPlace, ViewQualifier, ViewScope } from "@reemoat/protocol";
import { BookmarkPlus, ListChecks, ListFilter, MoreHorizontal, Pencil, Pin, PinOff, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD, Icon, IconButton, Menu, menuRow, tabPill } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { CHECKBOX } from "../../ui/kit/Field";
import { Board, type LayoutProps } from "../board/Board";
import { SelectBar } from "../board/SelectBar";
import { useApp } from "../context";
import { useAllowed } from "../processes/hooks";
import { usePhone } from "../hooks";
import { Modal } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { isActive } from "../types";
import { arranged } from "./arrange";
import { useViews } from "./box";
import { LooksContext, useApplied, useLooksValue } from "./context";
import { DisplayMenu, LAYOUT_NAME, withLayout } from "./DisplayMenu";
import { conditionCount, ruleWords, toggleValue, trimmed, withRule } from "./filter";
import { FilterMenu } from "./FilterMenu";
import { Gantt } from "./Gantt";
import { Lanes } from "./Lanes";
import { List } from "./List";
import { BUILTIN, BUILTIN_NAME, builtinDefinition, builtinPlace, isBuiltin, type Builtin } from "./places";
import { useSelection } from "./selection";
import { Table } from "./Table";
import { FirstSteps } from "./FirstSteps";

export type Place = { kind: "view"; id: string } | { kind: "mine"; tab: string | null } | { kind: "project"; id: string };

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
  const looks = useLooksValue();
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

  if (held.definition === null) {
    return (
      <>
        <PageHeader title="View" />
        {views.views === null ? <p className="p-4 text-sm text-muted">Loading…</p> : <Blank title="No such view" text="It was deleted, or it is not shared with you."><Button onClick={() => go(href.board)}>Open all tasks</Button></Blank>}
      </>
    );
  }
  return (
    <LooksContext.Provider value={looks}>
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
  const [menu, setMenu] = useState<"filter" | "display" | "save" | "rename" | null>(null);
  const definition = held.definition;
  // The menus follow at once; the thousands of tasks a moment later.
  const drawn = useDeferredValue(definition);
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
  const selecting = selection.chosen !== null;
  const busy = useMemo(() => state.tasks.filter((task) => isActive(task.run) && task.run?.status === "running").length, [state.tasks]);
  const working = definition.filter.rules.some((rule) => !("rules" in rule) && rule.field === "working");
  const conditions = conditionCount(definition.filter);
  const preset = place.kind === "project" ? { projectId: place.id } : {};
  const view = saved === undefined ? undefined : views.views?.find((one) => one.id === saved);
  const mayChange = view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
  const changed = saved !== undefined && views.drafts.has(saved);
  const pin = saved !== undefined ? { type: "view" as const, id: saved } : place.kind === "project" ? { type: "project" as const, id: place.id } : null;
  const builtins = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
  const viewName = (id: string): string => (isBuiltin(id) ? BUILTIN_NAME[id] : (views.views?.find((one) => one.id === id)?.name ?? id));
  const current = place.kind === "view" ? place.id : place.kind === "mine" ? "mine" : null;
  const props: LayoutProps = { groups, definition: drawn, selection, change: held.change, writes, preset };

  return (
    <>
      <PageHeader
        title={
          current === null ? (
            <button type="button" className="tap min-w-0 truncate text-sm font-semibold" onClick={() => place.kind === "project" && go(href.project(place.id))}>{held.title}</button>
          ) : (
            <Dropdown
              variant="chip"
              label="View"
              items={builtins.map((id) => ({ value: id, label: viewName(id) }))}
              value={current}
              onChange={(id) => go(id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id))}
              trigger={<span className="truncate text-sm font-semibold text-fg">{held.title}</span>}
            />
          )
        }
      >
        {(busy > 0 || working) && !phone && (
          <button
            type="button"
            aria-pressed={working}
            onClick={() => held.change({ ...definition, filter: working ? { ...definition.filter, rules: definition.filter.rules.filter((rule) => "rules" in rule || rule.field !== "working") } : toggleValue(definition.filter, "working", "true") })}
            className={`tap press inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${working ? "border-brand bg-brand/10 text-brand" : "border-edge text-brand hover:bg-raised"}`}
          >
            <WorkingMark />
            {busy}
            <span className="hidden lg:inline">{busy === 1 ? "agent working" : "agents working"}</span>
          </button>
        )}
        <IconButton icon={ListFilter} label="Filter" size={phone ? "bar" : "nav"} active={conditions > 0} onClick={() => setMenu("filter")} />
        <IconButton icon={SlidersHorizontal} label={`Display: ${LAYOUT_NAME[definition.layout]}`} size={phone ? "bar" : "nav"} onClick={() => setMenu("display")} />
        {!phone && (
          <Dropdown
            variant="chip"
            label="Layout"
            align="right"
            items={(Object.keys(LAYOUT_NAME) as (keyof typeof LAYOUT_NAME)[]).map((value) => ({ value, label: LAYOUT_NAME[value] }))}
            value={definition.layout}
            onChange={(layout) => held.change(withLayout(definition, layout))}
            trigger={<span className="text-xs">{LAYOUT_NAME[definition.layout]}</span>}
          />
        )}
        {state.workspace?.role !== undefined && (
          <Menu align="right" panelClassName="w-56" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label="View actions" size={phone ? "bar" : "nav"} expanded={open} onClick={toggle} />}>
            {(close) => {
              const item = (words: string, icon: typeof Plus, work: () => void): ReactNode => (
                <button type="button" role="menuitem" onClick={() => { close(); work(); }} className={`${menuRow("center")} hover:bg-raised`}>
                  <Icon as={icon} size={14} />
                  {words}
                </button>
              );
              return (
                <>
                  {writes && item("Save as a view…", BookmarkPlus, () => setMenu("save"))}
                  {pin !== null && item(store.views.isPinned(pin) ? "Unpin" : "Pin to the side panel", store.views.isPinned(pin) ? PinOff : Pin, () => void store.views.togglePin(pin))}
                  {mayChange && item("Rename or share…", Pencil, () => setMenu("rename"))}
                  {mayChange && item("Delete view", Trash2, () => void store.views.remove(view.id).then((done) => done && go(href.board)))}
                  {item("Manage views", SlidersHorizontal, () => go(href.page("work", "saved")))}
                </>
              );
            }}
          </Menu>
        )}
        {writes && selectable && <IconButton icon={ListChecks} label="Select tasks" size={phone ? "bar" : "nav"} active={selecting} onClick={() => (selecting ? selection.done() : selection.start())} />}
        {!writes ? null : phone ? (
          <IconButton icon={Plus} label="New task" size="bar" onClick={() => ui.newTask(preset)} />
        ) : (
          <Button tone="primary" size="sm" onClick={() => ui.newTask(preset)}>
            <Icon as={Plus} size={14} />
            New task
          </Button>
        )}
      </PageHeader>

      {place.kind === "mine" && (
        <div className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-edge px-3 py-1.5">
          {TABS.map((one) => (
            <button key={one} type="button" aria-pressed={tab === one} onClick={() => go(href.mine(one))} className={tabPill(tab === one)}>
              {TAB_NAME[one]}
            </button>
          ))}
        </div>
      )}
      {(definition.filter.rules.length > 0 || changed) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-edge px-3 py-1.5">
          {definition.filter.rules.map((rule, index) => {
            const words = ruleWords(rule, { members: state.members, agents: state.agents, projects: state.projects, labels: state.labels });
            return (
              <span key={index} className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-full bg-raised pl-2.5 text-xs">
                <button type="button" onClick={() => setMenu("filter")} className="tap min-w-0 truncate">{words}</button>
                <button type="button" aria-label={`Remove filter ${words}`} onClick={() => held.change({ ...definition, filter: withRule(definition.filter, index, null) })} className="tap flex size-7 shrink-0 items-center justify-center text-muted">
                  <Icon as={X} size={12} />
                </button>
              </span>
            );
          })}
          {definition.filter.rules.length > 1 && definition.filter.match === "any" && <span className="text-2xs text-muted">matching any</span>}
          {definition.filter.rules.length > 0 && <Button size="sm" tone="ghost" onClick={held.reset}>Reset</Button>}
          {changed && view !== undefined && (
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <span role="status" className="text-xs text-muted">{views.conflict === view.id ? "Changed by somebody else." : "View changed."}</span>
              {mayChange && <Button size="sm" tone="primary" onClick={() => void store.views.patch(view.id, { definition: { ...definition, filter: trimmed(definition.filter) } })}>Save</Button>}
              <Button size="sm" tone="ghost" onClick={() => store.views.draft(view.id, null)}>Discard</Button>
            </span>
          )}
        </div>
      )}

      {state.tasks.length === 0 ? (
        <>
          <Blank title="No tasks yet" text={writes ? "A task is a piece of work you write down and give to an agent, or keep for yourself." : "Tasks of the projects shared with you appear here."}>
            {writes && <Button tone="primary" onClick={() => ui.newTask(preset)}>New task</Button>}
          </Blank>
          {writes && <FirstSteps />}
        </>
      ) : applied.tasks.length === 0 ? (
        <Blank title="Nothing matches" text={conditions > 0 ? "The filters leave no task here." : "There is no task of this kind."}>
          {conditions > 0 && <Button onClick={held.reset}>Reset filters</Button>}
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

      {selection.chosen !== null && (
        <SelectBar chosen={groups.flatMap((one) => one.tasks.filter((task) => selection.chosen!.has(task.id)))} shown={selection.order.current().length} onAll={() => selection.add(selection.order.current())} onDone={selection.done} />
      )}
      {menu === "filter" && <FilterMenu filter={definition.filter} change={(filter) => held.change({ ...definition, filter })} reset={held.reset} onClose={() => setMenu(null)} />}
      {menu === "display" && <DisplayMenu definition={definition} change={held.change} onClose={() => setMenu(null)} />}
      {menu === "save" && <NameView title="Save as a view" held={held} tab={tab} place={place} onClose={() => setMenu(null)} />}
      {menu === "rename" && view !== undefined && <RenameView id={view.id} name={view.name} shared={view.visibility === "workspace"} mine={view.scope === "my"} onClose={() => setMenu(null)} />}
    </>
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
    <Modal title={title} onClose={onClose} footer={<Button tone="primary" disabled={off} onClick={() => void save()}>{action}</Button>}>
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
      <p className="max-w-sm text-sm text-muted">{text}</p>
      {children}
    </div>
  );
}
