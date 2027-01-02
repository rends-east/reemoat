import { Blocks, Button, carried, Confirm, Empty, Foot, FootActs, FormGroup, FormRow, Grip, IconButton, Inline, Input, List, ListRow, MarkedLine, QuietPick, RowActions, Text, useReorder, type MenuItem } from "@reemoat/ui";
import { PROPERTY_LIMITS, PROPERTY_TYPES, propField } from "@reemoat/protocol";
import { Trash2, ArrowLeft, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import type { PropertyInput } from "../api";
import { useApp } from "../context";
import { formReset, LabelDot } from "../parts";
import { TypeMark } from "../properties/marks";
import { archived, living, TYPE_NAME } from "../properties/model";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { SubPage } from "./SubPage";
import { LABEL_COLORS, type LabelColor, type PropertyType, type TeamProperty } from "../types";
import { openTasks } from "../views/openWith";

export const propertyPage = (which: string): string => href.setting("labels", `p-${which}`);

const listPage = (): string => href.setting("labels", "properties");
const count = (n: number): string => `${n} ${n === 1 ? "task" : "tasks"}`;
const have = (n: number): string => `${n} ${n === 1 ? "task has" : "tasks have"} it`;
const colorName = (color: string): string => color.charAt(0).toUpperCase() + color.slice(1);
const dot = (color: string): ReactNode => <LabelDot color={color as LabelColor} />;

function useProperties(): TeamProperty[] {
  const { store, state } = useApp();
  useEffect(() => void store.loadProperties(), [store, state.workspace?.id]);
  return state.properties;
}

const note = (property: TeamProperty): ReactNode => <MarkedLine words={TYPE_NAME[property.type]} items={property.options.map((one) => ({ key: one.id, mark: dot(one.color), words: one.name }))} />;

export function PropertiesList(): ReactNode {
  const { store, state } = useApp();
  const staff = rightsOf(state.workspace?.role).settings;
  const all = useProperties();
  const [moved, setMoved] = useState<{ of: TeamProperty[]; to: TeamProperty[] } | null>(null);
  const shown = moved?.of === all ? moved.to : living(all);
  const gone = archived(all).length;
  const move = (one: TeamProperty, to: number): void => {
    const from = shown.indexOf(one);
    if (to < 0 || to >= shown.length || to === from) return;
    const next = [...shown];
    next.splice(from, 1);
    next.splice(to, 0, one);
    setMoved({ of: all, to: next });
    void store.act((w) => store.client.patchProperty(w, one.id, { position: to })).then(() => store.loadProperties());
  };
  const ids = shown.map((one) => one.id);
  const reorder = useReorder({
    ids,
    enabled: staff,
    grip: true,
    onMove: (next) => {
      const id = carried(ids, next);
      const one = shown.find((each) => each.id === id);
      if (one !== undefined) move(one, next.indexOf(one.id));
    },
  });
  const archive = async (one: TeamProperty): Promise<void> => {
    await store.act((w) => store.client.patchProperty(w, one.id, { archived: true }));
    await store.loadProperties();
  };
  return (
    <Blocks>
      {shown.length === 0 && <Empty {...(staff && { action: <Button size="sm" kind="quiet" flush="start" icon={SlidersHorizontal} onClick={() => go(propertyPage("new"))}>Add a property</Button> })}>No properties yet…</Empty>}
      {shown.length > 0 && (
        <List label="Properties">
          {shown.map((one, at) => {
            const items: MenuItem[] = [
              { kind: "act", label: "Edit", onPick: () => go(propertyPage(one.id)) },
              { kind: "act", label: "Move up", disabled: at === 0, onPick: () => move(one, at - 1) },
              { kind: "act", label: "Move down", disabled: at === shown.length - 1, onPick: () => move(one, at + 1) },
              { kind: "line" },
              { kind: "act", label: "Archive", onPick: () => void archive(one) },
            ];
            return (
              <div key={one.id} {...reorder.item(one.id)}>
                <ListRow
                  marker={false}
                  {...(staff && { href: propertyPage(one.id) })}
                  lead={
                    <Inline gap="xs">
                      {staff && <Grip label={`Move ${one.name}; arrows move it`} press={reorder.press(one.id)} onStep={(by) => move(one, at + by)} />}
                      <TypeMark type={one.type} size={16} />
                    </Inline>
                  }
                  title={<bdi className="block truncate">{one.name}</bdi>}
                  note={note(one)}
                  menu={staff ? <RowActions label={`Actions for ${one.name}`} items={items} /> : undefined}
                >
                  {(one.tasks ?? 0) === 0 ? (
                    <Text role="small" tone="muted">{count(0)}</Text>
                  ) : (
                    <span className="relative">
                      <Button size="sm" kind="quiet" onClick={() => openTasks(store, propField(one.id), "none", true)}>{count(one.tasks ?? 0)}</Button>
                    </span>
                  )}
                </ListRow>
              </div>
            );
          })}
        </List>
      )}
      {gone > 0 && (
        <List label="Archived">
          <ListRow title="Archived" href={propertyPage("archived")}>
            <Text role="small" tone="muted">{gone}</Text>
          </ListRow>
        </List>
      )}
    </Blocks>
  );
}

function Archived(): ReactNode {
  const { store, state } = useApp();
  const staff = rightsOf(state.workspace?.role).settings;
  const gone = archived(useProperties());
  const [deleting, setDeleting] = useState<TeamProperty | null>(null);
  const [error, setError] = useState<{ id: string; words: string } | null>(null);
  const restore = async (one: TeamProperty): Promise<void> => {
    setError(null);
    try {
      await store.client.patchProperty(state.workspace!.id, one.id, { archived: false });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      setError({ id: one.id, words: errorText(cause) });
    }
    await store.loadProperties();
  };
  return (
    <>
      <SubPage title="Archived properties" back={listPage()} name="Properties">
        <Blocks>
          {gone.length === 0 && <Empty page>Nothing is archived</Empty>}
          {gone.length > 0 && (
            <List label="Archived properties">
              {gone.map((one) => (
                <ListRow
                  key={one.id}
                  marker={false}
                  lead={<TypeMark type={one.type} size={16} />}
                  title={<bdi className="block truncate">{one.name}</bdi>}
                  note={error?.id === one.id ? <Text role="small" tone="danger">{error.words}</Text> : `${TYPE_NAME[one.type]} · ${count(one.tasks ?? 0)}`}
                  menu={
                    staff ? (
                      <RowActions
                        label={`Actions for ${one.name}`}
                        items={[
                          { kind: "act", label: "Restore", onPick: () => void restore(one) },
                          { kind: "line" },
                          { kind: "act", label: "Delete…", danger: true, onPick: () => setDeleting(one) },
                        ]}
                      />
                    ) : undefined
                  }
                />
              ))}
            </List>
          )}
        </Blocks>
      </SubPage>
      {deleting !== null && (
        <Confirm
          title={`Delete ${deleting.name}?`}
          confirm="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={() => void store.act((w) => store.client.deleteProperty(w, deleting.id)).then(() => (setDeleting(null), store.loadProperties()))}
        >
          <Text as="p" wrap>{(deleting.tasks ?? 0) === 0 ? "No task has a value of it." : `Its value goes from ${count(deleting.tasks ?? 0)}.`}</Text>
        </Confirm>
      )}
    </>
  );
}

export function PropertyPage({ which }: { which: string }): ReactNode {
  const { state } = useApp();
  const all = useProperties();
  const staff = rightsOf(state.workspace?.role).settings;
  if (which === "archived") return <Archived />;
  const old = all.find((one) => one.id === which && !one.archived) ?? null;
  if (!staff || (which !== "new" && old === null)) {
    return (
      <SubPage title="Property" back={listPage()} name="Properties">
        <Empty page act={{ icon: ArrowLeft, label: "Go to properties", onPress: () => go(href.setting("labels", "properties")), fill: true }}>This property is not here</Empty>
      </SubPage>
    );
  }
  return <Editing key={which} old={old} />;
}

interface Row {
  key: string;
  id?: string;
  name: string;
  color: LabelColor;
}

const OPTION_CODES: ReadonlySet<string> = new Set(["bad_options", "option_exists", "option_in_use"]);

function Editing({ old }: { old: TeamProperty | null }): ReactNode {
  const { store, state } = useApp();
  const serial = useRef(0);
  const fresh = (at: number): Row => ({ key: `new${(serial.current += 1)}`, name: "", color: LABEL_COLORS[at % LABEL_COLORS.length]! });
  const [name, setName] = useState(old?.name ?? "");
  const [type, setType] = useState<PropertyType>(old?.type ?? "select");
  const [rows, setRows] = useState<Row[]>(() => (old === null ? [fresh(0)] : old.options.map((one) => ({ key: one.id, id: one.id, name: one.name, color: one.color as LabelColor }))));
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "name" | "options"; words: string } | null>(null);
  const used = (id: string | undefined): number => old?.options.find((one) => one.id === id)?.tasks ?? 0;
  const set = (key: string, patch: Partial<Row>): void => (setError(null), setRows(rows.map((one) => (one.key === key ? { ...one, ...patch } : one))));
  const add = (): void => {
    if (rows.length >= PROPERTY_LIMITS.options) return;
    const row = fresh(rows.length);
    setError(null);
    setRows([...rows, row]);
    setAdded(row.key);
  };
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= rows.length) return;
    const next = [...rows];
    next.splice(to, 0, ...next.splice(from, 1));
    setRows(next);
  };
  const shape = (title: string, kind: PropertyType, options: Row[]): string => JSON.stringify([title, kind, options.map((one) => [one.id ?? "", one.name, old === null ? "" : one.color])]);
  const blank = (): Row[] => (old === null ? [fresh(0)] : old.options.map((one) => ({ key: one.id, id: one.id, name: one.name, color: one.color as LabelColor })));
  const changed = shape(name, type, rows) !== shape(old?.name ?? "", old?.type ?? "select", old === null ? [{ key: "", name: "", color: LABEL_COLORS[0]! }] : blank());
  const reset = (): void => {
    const before = { name, type, rows };
    setName(old?.name ?? "");
    setType(old?.type ?? "select");
    setRows(blank());
    setError(null);
    if (old === null) document.querySelector<HTMLInputElement>('input[aria-label="Name"]')?.focus();
    formReset(() => {
      setName(before.name);
      setType(before.type);
      setRows(before.rows);
    });
  };
  const ids = rows.map((one) => one.key);
  const reorder = useReorder({ ids, enabled: true, grip: true, onMove: (next) => setRows(next.map((key) => rows.find((one) => one.key === key)!)) });
  const save = async (): Promise<void> => {
    if (name.trim() === "" || busy) return;
    const options = type === "select" ? rows.filter((one) => one.id !== undefined || one.name.trim() !== "").map((one) => ({ ...(one.id !== undefined && { id: one.id }), name: one.name.trim(), color: one.color })) : [];
    const w = state.workspace!.id;
    setBusy(true);
    setError(null);
    try {
      if (old === null) await store.client.createProperty(w, { name: name.trim(), type, options } as PropertyInput);
      else await store.client.patchProperty(w, old.id, { name: name.trim(), ...(type === "select" && { options }) });
      await store.loadProperties();
      go(listPage());
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      const field = ApiError.isApiError(cause) && OPTION_CODES.has(cause.code) ? "options" : "name";
      setError({ field, words: ApiError.isApiError(cause) && cause.code === "property_exists" ? "There is a property of that name." : errorText(cause) });
    }
    setBusy(false);
  };
  return (
    <SubPage title={old === null ? "New property" : "Edit property"} back={listPage()} name="Properties">
        <Blocks>
          <FormGroup>
            <FormRow
              label="Name"
              field={<Input bare label="Name" autoFocus={old === null} placeholder="Name this property…" maxLength={PROPERTY_LIMITS.name} value={name} invalid={error?.field === "name"} onChange={(next) => (setError(null), setName(next))} onKeyDown={(event) => event.key === "Enter" && void save()} />}
              {...(error?.field === "name" && { error: error.words })}
            />
            {old === null ? (
              <FormRow label="Type">
                <QuietPick
                  look="words"
                  align="right"
                  label="Type"
                  value={type}
                  items={PROPERTY_TYPES.map((one) => ({ value: one, label: TYPE_NAME[one], adornment: <TypeMark type={one} /> }))}
                  onChange={setType}
                  trigger={<span>{TYPE_NAME[type]}</span>}
                />
              </FormRow>
            ) : (
              <FormRow label="Type" value={TYPE_NAME[type]} />
            )}
          </FormGroup>
          {type === "select" && (
            <FormGroup title="Options">
              {rows.map((row, at) => {
                const held = used(row.id);
                return (
                  <div key={row.key} {...reorder.item(row.key)}>
                    <FormRow
                      marker={false}
                      label={
                        <Inline gap="xs">
                          <Grip label={`Move ${row.name || "option"}; arrows move it`} press={reorder.press(row.key)} onStep={(by) => move(at, at + by)} />
                          <QuietPick
                            look="mark"
                            label="Colour"
                            items={LABEL_COLORS.map((one) => ({ value: one, label: colorName(one), adornment: dot(one) }))}
                            value={row.color}
                            onChange={(color) => set(row.key, { color })}
                            trigger={dot(row.color)}
                          />
                          <Input
                            bare
                            autoFocus={added === row.key}
                            label={`Option ${at + 1}`}
                            placeholder="Option"
                            maxLength={PROPERTY_LIMITS.option}
                            value={row.name}
                            onChange={(next) => set(row.key, { name: next })}
                            onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && add()}
                          />
                        </Inline>
                      }
                    >
                      <span title={held > 0 ? have(held) : undefined} className="flex">
                        <IconButton
                          icon={Trash2}
                          label={held > 0 ? have(held) : `Remove ${row.name || "option"}`}
                          disabled={held > 0}
                          onClick={() => (setError(null), setRows(rows.filter((one) => one.key !== row.key)))}
                        />
                      </span>
                    </FormRow>
                  </div>
                );
              })}
              {rows.length < PROPERTY_LIMITS.options && <FormRow label="Add option" kind="act" marker={false} onPress={add} />}
              {error?.field === "options" && (
                <FormRow marker={false} label={<span role="alert"><Text role="small" tone="danger">{error.words}</Text></span>} />
              )}
            </FormGroup>
          )}
          <Foot>
            <Button wide kind="finish" busy={busy} disabled={name.trim() === ""} onClick={() => void save()}>{old === null ? "Create" : "Save"}</Button>
          </Foot>
          <FootActs {...(changed && { cancel: { label: old === null ? "Reset" : "Undo changes", onPress: reset } })} />
        </Blocks>
    </SubPage>
  );
}
