/** Where the switch is kept; it counts only with the lock beside it, which is how a machine already kept local is read. */
export interface LocalOnlyStore {
  locked(): boolean;
  setLocked(on: boolean): void;
  localOnly(): boolean;
  setLocalOnly(on: boolean): void;
}

/** A machine kept to its owner's own computer: it links to no server and calls nobody outside. */
export class LocalOnly {
  private readonly watchers = new Set<() => void>();

  private constructor(private readonly store: LocalOnlyStore) {}

  static over(store: LocalOnlyStore): LocalOnly {
    return new LocalOnly(store);
  }

  get on(): boolean {
    return this.store.locked() && this.store.localOnly();
  }

  set(on: boolean): void {
    if (on) this.store.setLocked(true);
    this.store.setLocalOnly(on);
    for (const listener of [...this.watchers]) listener();
  }

  /** Called after every write; the listener reads `on`, since a write may have changed nothing. */
  onChange(listener: () => void): void {
    this.watchers.add(listener);
  }
}
