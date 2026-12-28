import { AwayLink, ChipButton, Input, Popover, QuietPick, RowActions, Stack, Switch, Text, Valued, ValueButton, ValueLine } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { DayChip } from "../board/Chips";
import { DayField } from "../../ui/kit/DayField";
import { useApp } from "../context";
import type { PropertyValue, TeamProperty } from "../types";
import { today as todayIn } from "../prefs";
import { TypeMark, ValueMark, OptionDot } from "./marks";
import { linkWords, maxTyped, personWords, typed, valueWords } from "./model";

/** A number, a text or a link typed on a layer: Enter or pressing elsewhere keeps it, Escape drops it. */
function Typing({ property, value, anchor, onSave, onClose }: { property: TeamProperty; value: PropertyValue | undefined; anchor: RefObject<Element | null>; onSave: (next: PropertyValue | null) => void; onClose: () => void }): ReactNode {
  const [words, setWords] = useState(value === undefined ? "" : String(value));
  const [error, setError] = useState<string | null>(null);
  const dropped = useRef(false);
  const keep = (): boolean => {
    const read = typed(property, words);
    if (!read.ok) {
      setError(read.error);
      return false;
    }
    if ((read.value ?? undefined) !== value) onSave(read.value);
    return true;
  };
  const close = (): void => {
    if (!dropped.current) keep();
    onClose();
  };
  return (
    <Popover anchor={anchor} label={property.name} width="18rem" onClose={close}>
      <Stack gap="2xs">
        <Input
          label={property.name}
          autoFocus
          verbatim={property.type !== "text"}
          value={words}
          maxLength={maxTyped(property.type)}
          invalid={error !== null}
          placeholder={property.type === "link" ? "https://" : property.name}
          {...(property.type === "link" && { type: "url" as const })}
          onChange={(next) => (setWords(next), setError(null))}
          onKeyDown={(event) => {
            if (event.key === "Escape") dropped.current = true;
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (keep()) {
              dropped.current = true;
              onClose();
            }
          }}
        />
        {error !== null && <Text role="small" tone="danger">{error}</Text>}
      </Stack>
    </Popover>
  );
}

/** True a frame after `asked`: the menu that added the field is still putting the focus back. */
function useAsked(asked: boolean, open: () => void): void {
  useEffect(() => {
    if (!asked) return;
    const frame = requestAnimationFrame(open);
    return () => cancelAnimationFrame(frame);
  }, [asked]);
}

interface FieldProps {
  property: TeamProperty;
  value: PropertyValue | undefined;
  onChange: (next: PropertyValue | null) => void;
}

/** A person or an option, out of a list of the kit. */
function Listed({ property, value, onChange, look, asked = false }: FieldProps & { look: "value" | "chip"; asked?: boolean }): ReactNode {
  const { state } = useApp();
  const holder = useRef<HTMLSpanElement | null>(null);
  useAsked(asked, () => holder.current?.querySelector("button")?.click());
  const person = property.type === "person";
  const items = [
    { value: "", label: "No value" },
    ...(property.type === "select" ? property.options.map((one) => ({ value: one.id, label: one.name, adornment: <OptionDot color={one.color} /> })) : []),
    ...(person ? state.members.map((one) => ({ value: one.userId, label: personWords(state.members, one.userId), adornment: <ValueMark property={property} value={one.userId} members={state.members} /> })) : []),
    ...(property.type === "checkbox" ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] : []),
  ];
  const words = value === undefined ? null : valueWords(property, value, state.members, todayIn());
  const chosen = value === undefined ? "" : String(value);
  return (
    <span ref={holder} className="flex min-w-0">
      <QuietPick
        label={property.name}
        value={chosen}
        items={items}
        search={person}
        look={look}
        onChange={(next) => onChange(next === "" ? null : property.type === "checkbox" ? next === "true" : next)}
        trigger={
          look === "value" ? (
            <Valued mark={<ValueMark property={property} value={value} members={state.members} />} muted={words === null}>
              <span className="truncate">{words ?? "No value"}</span>
            </Valued>
          ) : (
            <>
              <ValueMark property={property} value={value} members={state.members} />
              <span className="truncate">{words === null ? property.name : `${property.name} · ${words}`}</span>
            </>
          )
        }
      />
    </span>
  );
}

/** A value as a task page's row draws and changes it. */
export function PropertyValueRow({ property, value, writes, onChange }: FieldProps & { writes: boolean }): ReactNode {
  const { state } = useApp();
  const [editing, setEditing] = useState(false);
  const anchor = useRef<HTMLSpanElement | null>(null);
  const words = value === undefined ? null : valueWords(property, value, state.members, todayIn());
  const shown = (
    <Valued mark={property.type === "select" || property.type === "person" ? <ValueMark property={property} value={value} members={state.members} /> : <TypeMark type={property.type} />} muted={words === null}>
      <span className="truncate">{words ?? "No value"}</span>
    </Valued>
  );
  if (property.type === "checkbox") {
    return (
      <ValueLine>
        <Switch label={property.name} on={value === true} disabled={!writes} onChange={onChange} />
      </ValueLine>
    );
  }
  if (property.type === "link" && value !== undefined) {
    return (
      <ValueLine ref={anchor} room={writes}>
        <Valued mark={<TypeMark type="link" />}>
          <AwayLink href={String(value)}>{linkWords(String(value))}</AwayLink>
        </Valued>
        {writes && <RowActions label={`${property.name} link`} items={[{ kind: "act", label: "Edit", onPick: () => setEditing(true) }, { kind: "act", label: "Clear", onPick: () => onChange(null) }]} />}
        {editing && <Typing property={property} value={value} anchor={anchor} onSave={onChange} onClose={() => setEditing(false)} />}
      </ValueLine>
    );
  }
  if (!writes) return <ValueLine>{shown}</ValueLine>;
  if (property.type === "date") {
    return <DayField value={value === undefined ? null : String(value)} label={property.name} placeholder="No date" mark={<TypeMark type="date" />} onChange={onChange} />;
  }
  if (property.type === "select" || property.type === "person") return <Listed property={property} value={value} onChange={onChange} look="value" />;
  return (
    <ValueLine ref={anchor}>
      <ValueButton label={`${property.name}: ${words ?? "none"}`} title={words ?? undefined} expanded={editing} onPress={() => setEditing(!editing)}>
        {shown}
      </ValueButton>
      {editing && <Typing property={property} value={value} anchor={anchor} onSave={onChange} onClose={() => setEditing(false)} />}
    </ValueLine>
  );
}

/** A value as a new task's chip; `asked` opens it, as after adding it from "…". */
export function PropertyChip({ property, value, onChange, asked = false }: FieldProps & { asked?: boolean }): ReactNode {
  const { state } = useApp();
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const typedKind = property.type === "number" || property.type === "text" || property.type === "link";
  useAsked(asked && typedKind, () => setEditing(true));
  if (property.type === "date") return <DayChip name={property.name} value={value === undefined ? "" : String(value)} onChange={(next) => onChange(next === "" ? null : next)} open={asked} />;
  if (!typedKind) return <Listed property={property} value={value} onChange={onChange} look="chip" asked={asked} />;
  const words = value === undefined ? null : valueWords(property, value, state.members, todayIn());
  return (
    <>
      <ChipButton ref={button} expanded={editing} onPress={() => setEditing(!editing)}>
        <TypeMark type={property.type} />
        <span className="truncate">{words === null ? property.name : `${property.name} · ${words}`}</span>
      </ChipButton>
      {editing && <Typing property={property} value={value} anchor={button} onSave={onChange} onClose={() => setEditing(false)} />}
    </>
  );
}
