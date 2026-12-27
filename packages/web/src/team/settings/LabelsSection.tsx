import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Confirm, Dialog, DialogBody, DialogFoot, DialogHead, Empty, Form, FormGroup, FormRow, Inline, Input, List, ListRow, RowActions, SearchInput, Stack, Swatches, Text } from "@reemoat/ui";
import { useApp } from "../context";
import { LabelDot } from "../parts";
import { rightsOf } from "../roles";
import { LABEL_COLORS, type Label, type LabelColor } from "../types";
import { SettingsBody } from "./kit";

function Editor({ label, onClose }: { label: Label | null; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [name, setName] = useState(label?.name ?? "");
  const [color, setColor] = useState<LabelColor>(label?.color ?? "gray");
  const save = async (): Promise<void> => {
    const typed = name.trim();
    if (typed === "") return;
    const done = label === null ? (await store.createLabel(typed, color)) !== null : await store.act((w) => store.client.patchLabel(w, label.id, { name: typed, color }));
    if (done) onClose();
  };
  return (
    <Dialog title={label === null ? "New label" : "Edit label"} onClose={onClose}>
      <DialogHead />
      <Form onSubmit={() => void save()}>
        <DialogBody>
          <Stack gap="s">
            <FormGroup>
              <FormRow label="Name" field={<Input bare label="Name" autoFocus value={name} maxLength={60} onChange={setName} />} />
              <FormRow label="Colour" field={<Swatches label="Colour" items={LABEL_COLORS.map((one) => ({ value: one, name: one.charAt(0).toUpperCase() + one.slice(1), color: `var(--color-label-${one})` }))} value={color} onChange={setColor} />} />
            </FormGroup>
        </Stack>
        </DialogBody>
        <DialogFoot>
          <Button size="sm" kind="quiet" onClick={onClose}>Cancel</Button>
          <Button size="sm" kind="finish" type="submit" disabled={name.trim() === ""}>Save label</Button>
        </DialogFoot>
      </Form>
    </Dialog>
  );
}

export function LabelsPage(): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Label | "new" | null>(null);
  const [deleting, setDeleting] = useState<Label | null>(null);
  const used = (id: string): number => state.tasks.filter((task) => task.labelIds.includes(id)).length;
  const words = (count: number): string => `${count} ${count === 1 ? "task" : "tasks"}`;
  const shown = state.labels.filter((one) => one.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <SettingsBody
      title="Labels"
      wide
      actions={
        writes && (
          <Button size="sm" kind="primary" icon={Plus} onClick={() => setEditing("new")}>New label</Button>
        )
      }
    >
      <Stack gap="s">
        <div className="w-full sm:w-64">
          <SearchInput label="Search labels" value={query} onChange={setQuery} placeholder="Search labels" />
        </div>
        {shown.length === 0 ? (
          <Empty>{state.labels.length === 0 ? "No labels yet" : "No matching labels"}</Empty>
        ) : (
          <List label="Labels">
            {shown.map((label) => (
              <ListRow
                key={label.id}
                title={<Inline gap="xs"><LabelDot color={label.color} /><bdi className="truncate">{label.name}</bdi></Inline>}
                menu={
                  writes && (
                    <RowActions
                      label={`Actions for ${label.name}`}
                      items={[
                        { kind: "act", label: "Edit…", onPick: () => setEditing(label) },
                        { kind: "line" },
                        { kind: "act", label: "Delete…", danger: true, onPick: () => setDeleting(label) },
                      ]}
                    />
                  )
                }
              >
                <Text role="small" tone="muted">{words(used(label.id))}</Text>
              </ListRow>
            ))}
          </List>
        )}
      </Stack>
      {editing !== null && <Editor label={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deleting !== null && (
        <Confirm title="Delete label?" confirm="Delete" danger onClose={() => setDeleting(null)} onConfirm={() => void store.act((w) => store.client.deleteLabel(w, deleting.id)).then(() => setDeleting(null))}>
          <Text as="p">“{deleting.name}” comes off {words(used(deleting.id))}.</Text>
        </Confirm>
      )}
    </SettingsBody>
  );
}
