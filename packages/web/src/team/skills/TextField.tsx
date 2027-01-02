import { FormGroup, FormRow, TextArea, Tabs } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Markdown } from "../../ui/Markdown";

export const AREA = "block w-full rounded-md bg-(--field) px-3 py-2 font-mono text-xs leading-relaxed outline-none";

export function TextField({ value, onChange, label = "Text" }: { value: string; onChange: (next: string) => void; label?: string }): ReactNode {
  const [preview, setPreview] = useState(false);
  return (
    <FormGroup title={label} aside={<Tabs label={`${label} view`} items={[{ value: "write", label: "Write" }, { value: "preview", label: "Preview" }]} value={preview ? "preview" : "write"} onChange={(next) => setPreview(next === "preview")} />}>
      {preview ? (
        <FormRow label={<Markdown text={value} finished />} />
      ) : (
        <FormRow whole label={label} field={<TextArea bare verbatim label={label} placeholder="Write the skill…" value={value} onChange={onChange} />} />
      )}
    </FormGroup>
  );
}
