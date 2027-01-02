import { PanelRename } from "@reemoat/ui";
import type { ReactNode } from "react";
import { toast } from "../../ui/Toast";
import type { Picked } from "../board/TaskMenu";
import { maxTyped, propertyOf, typed } from "../properties/model";
import type { PropertyValue, Task, TeamProperty } from "../types";
import type { AnyColumn } from "./columns";

export type Edit = { kind: "pick"; what: Picked } | { kind: "type"; property: TeamProperty } | { kind: "open" } | null;

const PICKED: Partial<Record<string, Picked>> = { status: "status", priority: "priority", assignee: "assignee", project: "project", labels: "labels", stage: "stage", startOn: "start", dueOn: "due" };

export function editOf(id: AnyColumn, task: Task, properties: readonly TeamProperty[], writes: boolean): Edit {
  if (id === "title") return { kind: "open" };
  if (!writes) return null;
  const property = propertyOf(properties, id);
  if (property !== undefined) return property.type === "number" || property.type === "text" || property.type === "link" ? { kind: "type", property } : { kind: "pick", what: `prop:${property.id}` };
  const what = PICKED[id];
  return what === undefined || (what === "stage" && task.parentId === null) ? null : { kind: "pick", what };
}

export function TypedCell({ task, property, first, onSave, onEnd }: { task: Task; property: TeamProperty; first: string | undefined; onSave: (value: PropertyValue | null) => void; onEnd: () => void }): ReactNode {
  const raw = task.properties?.[property.id];
  return (
    <PanelRename
      value={raw === undefined ? "" : String(raw)}
      label={property.name}
      max={maxTyped(property.type)}
      allowEmpty
      {...(first !== undefined && { typed: first })}
      refuse={(next) => {
        const read = typed(property, next);
        if (!read.ok) toast("error", read.error);
        return !read.ok;
      }}
      onDone={(next) => {
        const read = typed(property, next);
        onEnd();
        if (read.ok) onSave(read.value);
      }}
      onCancel={onEnd}
    />
  );
}
