import { Blocks, Button, Confirm, Empty, IconButton, Input, List, ListRow, QuietPick, RowActions, SearchInput, Tabs, Text } from "@reemoat/ui";
import { Plus, X, Tags } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { useApp } from "../context";
import { LabelDot } from "../parts";
import { living } from "../properties/model";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { LABEL_COLORS, type Label, type LabelColor } from "../types";
import { openTasks } from "../views/openWith";
import { SettingsBody } from "./kit";
import { PropertiesList, propertyPage } from "./PropertiesSection";

const colorName = (color: LabelColor): string => color.charAt(0).toUpperCase() + color.slice(1);
const words = (count: number): string => `${count} ${count === 1 ? "task" : "tasks"}`;

function Editor({ label, autoFocus, onDone }: { label: Label | null; autoFocus: boolean; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const [name, setName] = useState(label?.name ?? "");
  const [color, setColor] = useState<LabelColor>(label?.color ?? "gray");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    const typed = name.trim();
    if (typed === "" || busy) return;
    const w = state.workspace!.id;
    setBusy(true);
    try {
      await (label === null ? store.client.createLabel(w, typed, color) : store.client.patchLabel(w, label.id, { name: typed, color }));
      setName("");
      setColor("gray");
      onDone();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      setError(ApiError.isApiError(cause) && cause.code === "label_exists" ? "There is a label of that name." : errorText(cause));
    }
    setBusy(false);
  };
  return (
    <ListRow
      marker="label-editor"
      title={
        <Input
          bare
          autoFocus={autoFocus || label !== null}
          label={label === null ? "New label" : `Name of ${label.name}`}
          placeholder="New label"
          value={name}
          maxLength={60}
          invalid={error !== null}
          onChange={(next) => (setError(null), setName(next))}
          onKeyDown={(event) => {
            if (event.key === "Enter") void save();
            if (event.key === "Escape" && label !== null) onDone();
          }}
        />
      }
      {...(error !== null && { note: <Text role="small" tone="danger">{error}</Text> })}
    >
      <QuietPick
        look="mark"
        align="right"
        label="Colour"
        items={LABEL_COLORS.map((one) => ({ value: one, label: colorName(one), adornment: <LabelDot color={one} /> }))}
        value={color}
        onChange={setColor}
        trigger={<LabelDot color={color} />}
      />
      {label !== null && <IconButton icon={X} label="Stop editing" onClick={onDone} />}
      <Button size="sm" kind="finish" disabled={name.trim() === ""} busy={busy} onClick={() => void save()}>{label === null ? "Add" : "Save"}</Button>
    </ListRow>
  );
}

export function LabelsPage({ tab }: { tab: string | null }): ReactNode {
  const { store, state } = useApp();
  const properties = tab === "properties";
  const staff = rightsOf(state.workspace?.role).settings;
  const writes = rightsOf(state.workspace?.role).write;
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Label | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<{ label: Label; count: number } | null>(null);
  const top = useRef<HTMLDivElement | null>(null);
  const used = (id: string): number => state.tasks.filter((task) => task.labelIds.includes(id)).length;
  const shown = state.labels.filter((one) => one.name.toLowerCase().includes(query.trim().toLowerCase()));
  const edit = (label: Label): void => {
    setEditing(label);
    top.current?.scrollIntoView({ block: "nearest" });
  };
  const ask = async (label: Label): Promise<void> => {
    let count = 0;
    if (await store.act(async (w) => void (count = await store.client.labelTasks(w, label.id)))) setDeleting({ label, count });
  };
  return (
    <SettingsBody title="Labels & properties" wide {...(properties && staff && living(state.properties).length > 0 && { actions: <Button size="sm" kind="primary" icon={Plus} onClick={() => go(propertyPage("new"))}>New property</Button> })}>
      <Blocks>
        <Tabs
          label="Labels & properties"
          value={properties ? "properties" : "labels"}
          items={[{ value: "labels", label: "Labels", count: state.labels.length }, { value: "properties", label: "Properties", count: living(state.properties).length }]}
          onChange={(next) => go(next === "labels" ? href.setting("labels") : href.setting("labels", "properties"))}
        />
        {properties ? <PropertiesList /> : (
        state.labels.length === 0 && !adding ? (
          <Empty {...(writes && { action: <Button size="sm" kind="quiet" flush="start" icon={Tags} onClick={() => setAdding(true)}>Add a label</Button> })}>No labels yet…</Empty>
        ) : (
        <>
        <div className="w-full sm:w-64">
          <SearchInput label="Search labels" value={query} onChange={setQuery} placeholder="Search labels" />
        </div>
        <div ref={top}>
          {(writes || shown.length > 0) && (
            <List label="Labels">
              {writes && <Editor key={editing?.id ?? "new"} autoFocus={adding} label={editing} onDone={() => setEditing(null)} />}
              {shown.map((label) => (
                <ListRow
                  key={label.id}
                  lead={<LabelDot color={label.color} />}
                  title={<bdi className="block truncate">{label.name}</bdi>}
                  current={editing?.id === label.id}
                  menu={
                    writes && (
                      <RowActions
                        label={`Actions for ${label.name}`}
                        items={[
                          { kind: "act", label: "Edit", onPick: () => edit(label) },
                          { kind: "line" },
                          { kind: "act", label: "Delete…", danger: true, onPick: () => void ask(label) },
                        ]}
                      />
                    )
                  }
                >
                  {used(label.id) === 0 ? (
                    <Text role="small" tone="muted">{words(0)}</Text>
                  ) : (
                    <Button size="sm" kind="quiet" onClick={() => openTasks(store, "label", label.id)}>{words(used(label.id))}</Button>
                  )}
                </ListRow>
              ))}
            </List>
          )}
        </div>
        {shown.length === 0 && state.labels.length > 0 && <Empty action={<Button size="sm" kind="quiet" flush="start" onClick={() => setQuery("")}>Clear the search</Button>}>Nothing matches…</Empty>}
        </>
        ))}
      </Blocks>
      {deleting !== null && (
        <Confirm
          title="Delete label?"
          confirm="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={() => void store.act((w) => store.client.deleteLabel(w, deleting.label.id)).then(() => (setDeleting(null), setEditing(null)))}
        >
          <Text as="p">“{deleting.label.name}” comes off {words(deleting.count)}.</Text>
        </Confirm>
      )}
    </SettingsBody>
  );
}
