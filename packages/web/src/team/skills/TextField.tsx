import { useState, type ReactNode } from "react";
import { tabPill } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Markdown } from "../../ui/Markdown";

export const AREA = "block w-full rounded-md border border-edge-strong bg-surface px-3 py-2 font-mono text-xs leading-relaxed outline-none";

/** Markdown written plainly, with a look at it. */
export function TextField({ value, onChange, label = "Text" }: { value: string; onChange: (next: string) => void; label?: string }): ReactNode {
  const [preview, setPreview] = useState(false);
  return (
    <div>
      <div role="group" aria-label={`${label} view`} className="mb-1.5 flex gap-1">
        <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)} className={tabPill(!preview)}>Write</button>
        <button type="button" aria-pressed={preview} onClick={() => setPreview(true)} className={tabPill(preview)}>Preview</button>
      </div>
      {preview ? (
        <div className="min-h-24 rounded-md border border-edge px-3 py-2 text-sm wrap-anywhere">
          <Markdown text={value} finished />
        </div>
      ) : (
        <textarea {...VERBATIM_FIELD} rows={12} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className={AREA} />
      )}
    </div>
  );
}
