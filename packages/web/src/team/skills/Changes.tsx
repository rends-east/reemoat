import type { ReactNode } from "react";
import { Drawn } from "../../ui/Verbatim";
import { lineDiff, type Change } from "./model";

const WHAT = { added: "added", removed: "removed", changed: "changed" } as const;

/** Each part that differs, whole and unclipped; `first` shows new text plainly, as nothing was there before. */
export function Changes({ changes, first = false }: { changes: readonly Change[]; first?: boolean }): ReactNode {
  if (changes.length === 0) return <p className="text-sm text-muted">No difference.</p>;
  return (
    <div className="flex flex-col gap-3">
      {changes.map((change) => (
        <section key={change.path} aria-label={change.path} className="overflow-hidden rounded-md border border-edge">
          <h3 className="flex flex-wrap gap-x-2 border-b border-edge bg-raised px-2 py-1 text-xs">
            <span className="min-w-0 font-mono wrap-anywhere">{change.path}</span>
            {!first && <span className="text-muted">{WHAT[change.what]}</span>}
          </h3>
          <pre className="sel-root px-2 py-1 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">
            {first ? (
              <Drawn text={change.newText} />
            ) : (
              lineDiff(change.oldText ?? "", change.newText).map((line, at) => (
                <div key={at} className={line.kind === "add" ? "bg-add" : line.kind === "del" ? "bg-del" : "text-muted"}>
                  <span className="select-none">{line.kind === "add" ? "+ " : line.kind === "del" ? "− " : "  "}</span>
                  <Drawn text={line.text} />
                </div>
              ))
            )}
          </pre>
        </section>
      ))}
    </div>
  );
}
