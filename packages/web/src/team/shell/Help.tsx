import { useEffect, useState, type ReactNode } from "react";
import { LINK, MENU_HEADING } from "../../ui/bits";
import { useApp } from "../context";
import { Modal } from "../parts";
import { SHORTCUTS } from "../shortcuts";

const DOCS = "https://github.com/rends-east/reemoat/blob/main/docs/TEAM.md";

export function Help({ onClose }: { onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // Without an answer the dialog is drawn without a version.
    store.client.health().then((found) => live && setVersion(found.version), () => {});
    return () => {
      live = false;
    };
  }, [store]);
  return (
    <Modal title="Help" onClose={onClose}>
      {SHORTCUTS.map(([group, keys]) => (
        <section key={group} aria-label={group}>
          <h3 className={MENU_HEADING}>{group}</h3>
          <dl>
            {keys.map(([key, words]) => (
              <div key={key} className="flex min-h-7 items-center gap-3 px-3 text-sm">
                <dt className="min-w-0 flex-1">{words}</dt>
                <dd className="shrink-0 text-xs text-muted tabular-nums">
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p className="mt-4 flex flex-wrap justify-between gap-2 px-3 text-xs text-muted">
        <a href={DOCS} target="_blank" rel="noreferrer" className={LINK}>
          Documentation
        </a>
        {version !== null && <span>Server {version}</span>}
      </p>
    </Modal>
  );
}
