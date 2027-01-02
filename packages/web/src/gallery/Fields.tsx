import type { ReactNode } from "react";
import { DayField, FormGroup, FormRow, Input, NumberInput, QuietPick, SearchInput, Stack, Text, TextArea, type DropdownItem } from "@reemoat/ui";

export const title = "Fields";

type State = "rest" | "filled" | "error" | "off";
const STATES: State[] = ["rest", "filled", "error", "off"];
const ITEMS: DropdownItem<string>[] = [{ value: "a", label: "Builder" }, { value: "b", label: "Reviewer" }];

function States({ name, make }: { name: string; make: (state: State) => { field?: ReactNode; value?: ReactNode; error?: string } }): ReactNode {
  return (
    <Stack gap="xs">
      <Text role="heading">{name}</Text>
      <FormGroup>
        {STATES.map((state) => {
          const one = make(state);
          return (
            <div key={state}>
              {one.field !== undefined
                ? <FormRow label={state} field={one.field} {...(one.error === undefined ? {} : { error: one.error })} />
                : <FormRow label={state}>{one.value}</FormRow>}
            </div>
          );
        })}
      </FormGroup>
    </Stack>
  );
}

export default function Fields(): ReactNode {
  const none = (): void => {};
  return (
    <div className="grid max-w-120 grid-cols-1 gap-8">
      <States name="Input" make={(s) => ({ field: <Input bare label="Name" value={s === "rest" ? "" : "Morning triage"} placeholder="Name" disabled={s === "off"} invalid={s === "error"} onChange={none} />, ...(s === "error" ? { error: "That is not a name." } : {}) })} />
      <States name="TextArea" make={(s) => ({ field: <TextArea bare label="Notes" value={s === "rest" ? "" : "A few words\nand a second line"} placeholder="Notes" disabled={s === "off"} onChange={none} />, ...(s === "error" ? { error: "Too long." } : {}) })} />
      <States name="Pick" make={(s) => ({ value: <QuietPick look="words" label="Assignee" items={ITEMS} value={s === "rest" ? null : "a"} disabled={s === "off"} onChange={none} trigger={<span>{s === "rest" ? "Choose" : "Builder"}</span>} /> })} />
      <States name="DayField" make={(s) => ({ value: <DayField look="capsule" label="Due" value={s === "rest" ? null : "2026-12-28"} tone={s === "error" ? "late" : "normal"} disabled={s === "off"} onChange={none} /> })} />
      <States name="NumberInput" make={(s) => ({ value: <NumberInput label="Count" value={s === "rest" ? null : 3} min={0} max={9} disabled={s === "off"} onChange={none} invalid={s === "error"} /> })} />
      <Stack gap="xs">
        <Text role="heading">Search, which stands alone on a page</Text>
        <SearchInput label="Search" value="" onChange={none} />
      </Stack>
    </div>
  );
}
