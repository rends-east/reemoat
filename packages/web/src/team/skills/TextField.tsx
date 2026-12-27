import { FormGroup, FormRow, Segments, TextArea } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Markdown } from "../../ui/Markdown";

/** Markdown written plainly, with a look at it. */
export const AREA = "block w-full rounded-md bg-(--field) px-3 py-2 font-mono text-xs leading-relaxed outline-none";

export function TextField({ value, onChange, label = "Text" }: { value: string; onChange: (next: string) => void; label?: string }): ReactNode {
  const [preview, setPreview] = useState(false);
  return (
    <div>
      <div role="group" aria-label={`${label} view`} className="mb-1.5 flex gap-1">
        <Segments label="Text" items={[{ value: "write", label: "Write" }, { value: "preview", label: "Preview" }]} value={preview ? "preview" : "write"} onChange={(next) => setPreview(next === "preview")} />
      </div>
      <FormGroup>
        {preview ? (
          <FormRow label={<Markdown text={value} finished />} />
        ) : (
          <FormRow label={<TextArea bare verbatim label={label} rows={12} value={value} onChange={onChange} />} />
        )}
      </FormGroup>
    </div>
  );
}
