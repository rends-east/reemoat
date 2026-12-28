/** "Set property" of several tasks: each property a line that opens its own values. */
import { MenuInput, Stack, Text } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Calendar } from "../../ui/kit/Calendar";
import type { MenuItem } from "../../ui/kit/menuModel";
import { today as todayIn } from "../prefs";
import type { Member, PropertyValue, Task, TeamProperty } from "../types";
import { OptionDot, TYPE_ICON } from "./marks";
import { maxTyped, personWords, typed } from "./model";

function Send({ property, send }: { property: TeamProperty; send: (value: PropertyValue) => void }): ReactNode {
  const [words, setWords] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="w-56 max-w-full">
      <Stack gap="2xs">
        <MenuInput
          label={property.name}
          {...(property.type === "link" && { placeholder: "https://" })}
          value={words}
          maxLength={maxTyped(property.type)}
          onChange={(next) => (setWords(next), setError(null))}
          onEnter={() => {
            const read = typed(property, words);
            if (!read.ok) setError(read.error);
            else if (read.value !== null) send(read.value);
          }}
        />
        {error !== null && <Text role="small" tone="danger">{error}</Text>}
      </Stack>
    </div>
  );
}

export function propertyItems(properties: readonly TeamProperty[], chosen: readonly Task[], members: readonly Member[], send: (id: string, value: PropertyValue | null) => void): MenuItem[] {
  return properties.map((property): MenuItem => {
    const all = (value: PropertyValue): boolean => chosen.length > 0 && chosen.every((task) => task.properties?.[property.id] === value);
    const some = (value: PropertyValue): boolean => !all(value) && chosen.some((task) => task.properties?.[property.id] === value);
    const pick = (value: PropertyValue, label: string, mark?: ReactNode): MenuItem => ({
      kind: "pick", label, checked: all(value), mixed: some(value), ...(mark !== undefined && { mark }), onPick: () => send(property.id, value),
    });
    const clear: MenuItem = { kind: "act", label: "Clear", onPick: () => send(property.id, null) };
    const items: MenuItem[] =
      property.type === "select" ? property.options.map((one) => pick(one.id, one.name, <OptionDot color={one.color} />))
      : property.type === "person" ? members.map((one) => pick(one.userId, personWords(members, one.userId)))
      : property.type === "checkbox" ? [pick(true, "Yes"), pick(false, "No")]
      : property.type === "date" ? [{ kind: "custom", label: property.name, pad: true, render: (close) => <Calendar value={null} today={todayIn()} onPick={(day) => (close(), send(property.id, day))} /> }]
      : [{ kind: "custom", label: property.name, render: (close) => <Send property={property} send={(value) => (close(), send(property.id, value))} /> }];
    return { kind: "sub", label: property.name, icon: TYPE_ICON[property.type], items: [...items, { kind: "line" }, clear], search: property.type === "person" && members.length > 8 };
  });
}
