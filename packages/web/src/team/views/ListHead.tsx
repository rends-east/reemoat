/** The filter and display buttons of a list page's head, and a link that opens a new tab from a menu. */
import { FormGroup, FormRow, IconButton, Inline, Pill, Popover, QuietPick } from "@reemoat/ui";
import { ArrowDown, ArrowUp, ListFilter, SlidersHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";

export interface FilterField<K extends string> {
  key: K;
  label: string;
  choices: readonly { value: string; label: string }[];
}

export function FilterButton<K extends string>({ fields, filter, onChange, onClear }: { fields: readonly FilterField<K>[]; filter: Record<K, readonly string[]>; onChange: (key: K, next: string[]) => void; onClear: () => void }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const on = fields.some((field) => filter[field.key].length > 0);
  const items: MenuItem[] = [
    ...fields.map(({ key, label, choices }): MenuItem => ({
      kind: "sub",
      label,
      ...(filter[key].length > 0 && { value: String(filter[key].length) }),
      items: choices.map((choice) => {
        const checked = filter[key].includes(choice.value);
        return { kind: "pick", label: choice.label, checked, keep: true, onPick: () => onChange(key, checked ? filter[key].filter((one) => one !== choice.value) : [...filter[key], choice.value]) };
      }),
    })),
    ...(on ? [{ kind: "line" } as const, { kind: "act", label: "Clear the filter", onPick: onClear } as const] : []),
  ];
  return (
    <>
      <IconButton ref={button} icon={ListFilter} label="Filter" size="compact" active={on} expanded={open} haspopup="menu" onClick={() => setOpen(!open)} />
      {open && <ActionMenu anchor={button} label="Filter" items={items} onClose={() => setOpen(false)} />}
    </>
  );
}

export function DisplayButton<O extends string, C extends string>({
  order,
  dir,
  columns,
  orders,
  orderName,
  allColumns,
  columnName,
  firstDir,
  onChange,
}: {
  order: O;
  dir: "asc" | "desc";
  columns: readonly C[];
  orders: readonly O[];
  orderName: Record<O, string>;
  allColumns: readonly C[];
  columnName: Record<C, string>;
  firstDir: Record<O, "asc" | "desc">;
  onChange: (next: { order?: O; dir?: "asc" | "desc"; columns?: C[] }) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const asc = dir === "asc";
  return (
    <>
      <IconButton ref={button} icon={SlidersHorizontal} label="Display" size="compact" expanded={open} haspopup="dialog" onClick={() => setOpen(!open)} />
      {open && (
        <Popover anchor={button} label="Display" width="20rem" align="right" onClose={() => setOpen(false)}>
          <FormGroup>
            <FormRow label="Order by">
              <QuietPick label="Order by" value={order} items={orders.map((one) => ({ value: one, label: orderName[one] }))} onChange={(next) => onChange({ order: next, dir: firstDir[next] })} trigger={<span>{orderName[order]}</span>} align="right" look="words" />
              <IconButton size="compact" icon={asc ? ArrowUp : ArrowDown} label={asc ? "Ascending" : "Descending"} onClick={() => onChange({ dir: asc ? "desc" : "asc" })} />
            </FormRow>
            <FormRow
              label="Columns"
              whole
              field={
                <Inline gap="xs" wrap>
                  {allColumns.map((one) => {
                    const on = columns.includes(one);
                    return (
                      <Pill key={one} bare selected={on} onClick={() => onChange({ columns: allColumns.filter((other) => (other === one ? !on : columns.includes(other))) })}>
                        {columnName[one]}
                      </Pill>
                    );
                  })}
                </Inline>
              }
            />
          </FormGroup>
        </Popover>
      )}
    </>
  );
}
