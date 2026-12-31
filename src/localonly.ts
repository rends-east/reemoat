export interface LocalOnlyStore {
  locked(): boolean;
  setLocked(on: boolean): void;
  localOnly(): boolean;
  setLocalOnly(on: boolean): void;
}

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

  onChange(listener: () => void): void {
    this.watchers.add(listener);
  }
}
