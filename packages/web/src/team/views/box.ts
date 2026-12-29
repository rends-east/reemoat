import { DEFAULT_DEFINITION, type TeamPin, type TeamView, type ViewDefinition, type ViewPreferences } from "@reemoat/protocol";
import { useSyncExternalStore } from "react";
import { ApiError, errorText } from "../../http";
import type { FeedEvent } from "../types";
import type { NewView, PinRef, ViewPatch, ViewsApi } from "./api";
import { untitledName } from "./arrange";
import { readDisplay, wipeDevice, writeDisplay } from "./places";

export interface ViewsState {
  /** Null until read. */
  views: TeamView[] | null;
  pins: TeamPin[];
  preferences: ViewPreferences;
  subscribed: ReadonlySet<string>;
  /** How each built-in place is shown, by `<place>`. */
  display: ReadonlyMap<string, ViewDefinition>;
  /** Changes to saved views not yet saved. */
  drafts: ReadonlyMap<string, ViewDefinition>;
  /** The saved view somebody else changed under a draft. */
  conflict: string | null;
}

export interface ViewsDeps {
  api: ViewsApi;
  workspace(): string | null;
  /** Every status key, archived too. */
  statuses?(): readonly string[];
  refused(text: string): void;
  signedOut(): void;
  storage: Storage | null;
}

const EMPTY: ViewsState = { views: null, pins: [], preferences: { order: [], hidden: [], projects: [] }, subscribed: new Set(), display: new Map(), drafts: new Map(), conflict: null };

const WORDS: Record<string, string> = {
  too_many_views: "You already have 100 saved views. Delete one first.",
  revision_conflict: "The view was changed by somebody else.",
  already_pinned: "That is already pinned.",
};

const samePin = (a: PinRef, b: PinRef): boolean => a.type === b.type && a.id === b.id;

/** Saved views, pins and how tasks are shown; its own box, so that a change of one redraws no task list. */
export class ViewsBox {
  private state: ViewsState = EMPTY;
  private readonly listeners = new Set<() => void>();
  private generation = 0;

  private constructor(private readonly deps: ViewsDeps) {}

  static create(deps: ViewsDeps): ViewsBox {
    return new ViewsBox(deps);
  }

  get = (): ViewsState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<ViewsState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  reset(): void {
    this.generation += 1;
    this.set(EMPTY);
  }

  wipe(): void {
    if (this.deps.storage !== null) wipeDevice(this.deps.storage);
  }

  private failed(cause: unknown): void {
    if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
    else this.deps.refused((ApiError.isApiError(cause) ? WORDS[cause.code] : undefined) ?? errorText(cause));
  }

  /** Quiet on failure: a server without views has none. */
  private async read(what: (w: string) => Promise<Partial<ViewsState>>): Promise<void> {
    const w = this.deps.workspace();
    const generation = this.generation;
    if (w === null) return;
    try {
      const patch = await what(w);
      if (generation === this.generation) this.set(patch);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
    }
  }

  async load(): Promise<void> {
    await Promise.all([this.loadViews(), this.loadPins(), this.loadPreferences(), this.loadSubscribed()]);
    if (this.state.views === null) this.set({ views: [] });
  }

  loadViews = (): Promise<void> => this.read(async (w) => ({ views: await this.deps.api.list(w) }));
  loadPins = (): Promise<void> => this.read(async (w) => ({ pins: await this.deps.api.pins(w) }));
  loadPreferences = (): Promise<void> => this.read(async (w) => {
    const held = await this.deps.api.preferences(w);
    return { preferences: { ...held, projects: held.projects ?? [] } };
  });
  loadSubscribed = (): Promise<void> => this.read(async (w) => ({ subscribed: new Set(await this.deps.api.subscribed(w)) }));

  heard(event: FeedEvent): void {
    if (event.kind === "view.changed" || event.kind === "view.deleted") void Promise.all([this.loadViews(), this.loadPins()]);
    else if (event.kind === "pins.changed") void this.loadPins();
    else if (event.kind === "view_preferences.changed") void this.loadPreferences();
    else if (event.kind === "subscribers.changed") void this.loadSubscribed();
    else if (event.kind === "project.gone" || event.kind === "project.people" || event.kind === "task.gone" || event.kind === "task.deleted") {
      void this.loadPins();
      if (event.kind === "project.gone" || event.kind === "project.people") void this.loadViews();
    }
  }

  /** What was read against fewer statuses is read from the device again. */
  statusesRead(): void {
    if (this.state.display.size > 0 && this.deps.storage !== null) this.set({ display: new Map() });
  }

  /** How a built-in place is shown: what this device last chose. */
  shownAt(place: string): ViewDefinition {
    let held = this.state.display.get(place);
    if (held === undefined) {
      const w = this.deps.workspace() ?? "";
      held = readDisplay(this.deps.storage ?? { getItem: () => null, setItem: () => {}, removeItem: () => {} }, w, place, this.deps.statuses?.());
      // Remembered without telling anybody: it is read while the page draws.
      this.state = { ...this.state, display: new Map(this.state.display).set(place, held) };
    }
    return held;
  }

  show(place: string, definition: ViewDefinition): void {
    const w = this.deps.workspace();
    if (w !== null && this.deps.storage !== null) writeDisplay(this.deps.storage, w, place, definition);
    this.set({ display: new Map(this.state.display).set(place, definition) });
  }

  /** A change to a saved view, kept until it is saved or discarded. */
  draft(id: string, definition: ViewDefinition | null): void {
    const drafts = new Map(this.state.drafts);
    const saved = this.state.views?.find((one) => one.id === id)?.definition;
    if (definition === null || JSON.stringify(definition) === JSON.stringify(saved)) drafts.delete(id);
    else drafts.set(id, definition);
    this.set({ drafts, ...(!drafts.has(id) && this.state.conflict === id && { conflict: null }) });
  }

  private put(view: TeamView): void {
    const views = this.state.views ?? [];
    this.set({ views: views.some((one) => one.id === view.id) ? views.map((one) => (one.id === view.id ? view : one)) : [...views, view] });
  }

  async create(input: NewView): Promise<TeamView | null> {
    const w = this.deps.workspace();
    if (w === null) return null;
    try {
      const made = await this.deps.api.create(w, input);
      this.put(made);
      return made;
    } catch (cause) {
      this.failed(cause);
      return null;
    }
  }

  /** A private view of the default look, named `Untitled view`, or `Untitled view 2` and on. */
  newView(): Promise<TeamView | null> {
    return this.create({ name: untitledName((this.state.views ?? []).map((one) => one.name)), scope: "workspace", visibility: "private", definition: DEFAULT_DEFINITION });
  }

  /** A conflict keeps the draft and reads the view again, so that saving once more is a choice. */
  async patch(id: string, patch: Omit<ViewPatch, "expectedRevision">): Promise<boolean> {
    const w = this.deps.workspace();
    const view = this.state.views?.find((one) => one.id === id);
    if (w === null || view === undefined) return false;
    try {
      this.put(await this.deps.api.patch(w, id, { ...patch, expectedRevision: view.revision }));
      if (patch.definition !== undefined) this.draft(id, null);
      this.set({ conflict: null });
      return true;
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.code === "revision_conflict") {
        await this.loadViews();
        this.set({ conflict: id });
      }
      this.failed(cause);
      return false;
    }
  }

  async remove(id: string): Promise<boolean> {
    const w = this.deps.workspace();
    if (w === null) return false;
    try {
      await this.deps.api.remove(w, id);
      this.set({ views: this.state.views?.filter((one) => one.id !== id) ?? null, pins: this.state.pins.filter((one) => one.type !== "view" || one.id !== id) });
      this.draft(id, null);
      return true;
    } catch (cause) {
      this.failed(cause);
      return false;
    }
  }

  /** What is put in order; the rest of the preferences stays as it is. */
  async arrange(patch: Partial<ViewPreferences>): Promise<void> {
    const w = this.deps.workspace();
    if (w === null) return;
    const preferences = { ...this.state.preferences, ...patch };
    this.set({ preferences });
    try {
      await this.deps.api.savePreferences(w, preferences);
    } catch (cause) {
      this.failed(cause);
      await this.loadPreferences();
    }
  }

  isPinned(pin: PinRef): boolean {
    return this.state.pins.some((one) => samePin(one, pin));
  }

  async togglePin(pin: PinRef): Promise<void> {
    const w = this.deps.workspace();
    if (w === null) return;
    const held = this.isPinned(pin);
    this.set({ pins: held ? this.state.pins.filter((one) => !samePin(one, pin)) : [...this.state.pins, { ...pin, position: this.state.pins.length + 1 }] });
    try {
      await (held ? this.deps.api.unpin(w, pin) : this.deps.api.pin(w, pin));
    } catch (cause) {
      this.failed(cause);
    }
    await this.loadPins();
  }

  async orderPins(pins: TeamPin[]): Promise<void> {
    const w = this.deps.workspace();
    if (w === null) return;
    this.set({ pins: pins.map((one, index) => ({ ...one, position: index + 1 })) });
    try {
      await this.deps.api.orderPins(w, pins);
    } catch (cause) {
      this.failed(cause);
      await this.loadPins();
    }
  }
}

export function useViews(box: ViewsBox): ViewsState {
  return useSyncExternalStore(box.subscribe, box.get);
}
