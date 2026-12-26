/** Avatar images read with the person's credential, one object URL for all who draw it, released by the last. */
export interface UrlDeps {
  create(blob: Blob): string;
  revoke(url: string): void;
}

interface Held {
  users: number;
  url: Promise<string | null>;
}

export class AvatarUrls {
  private readonly held = new Map<string, Held>();

  private constructor(private readonly deps: UrlDeps) {}

  static create(deps: UrlDeps): AvatarUrls {
    return new AvatarUrls(deps);
  }

  take(key: string, load: () => Promise<Blob>): { url: Promise<string | null>; release(): void } {
    let held = this.held.get(key);
    if (held === undefined) {
      // One that cannot be read is drawn as a letter.
      const made: Held = { users: 0, url: load().then((blob) => this.deps.create(blob), () => null) };
      this.held.set(key, made);
      held = made;
    }
    const mine = held;
    mine.users += 1;
    let done = false;
    return {
      url: mine.url,
      release: () => {
        if (done) return;
        done = true;
        mine.users -= 1;
        if (mine.users > 0) return;
        this.held.delete(key);
        void mine.url.then((url) => url !== null && this.deps.revoke(url));
      },
    };
  }
}
