import { memo, useState, type ReactNode } from "react";
import { seedForm } from "../plugins";
import type { PluginBlock, PluginField, PluginOpen, PluginRow, PluginView as PluginViewShape } from "../wire";
import { Button, DangerButton, Dot, Dropdown, Empty, FIELD, SETTINGS_HEADING, Spinner, SwitchRow } from "./bits";
import { Field } from "./kit/Field";
import { Group } from "./kit/List";
import { Trash2 } from "lucide-react";
import { sameEach } from "../values.js";

export function PluginView({
  view,
  busy,
  onAction,
  onOpen,
}: {
  view: PluginViewShape;
  busy: boolean;
  onAction: (actionId: string, context: { row?: string; form?: Record<string, string> }) => void;
  onOpen?: ((where: PluginOpen) => void) | undefined;
}): ReactNode {
  if (view.blocks.length === 0) {
    return <Empty>This plugin drew nothing.</Empty>;
  }
  return (
    <div className="flex flex-col gap-5">
      {view.blocks.map((block, index) => (
        <PluginBlockView key={index} block={block} busy={busy} onAction={onAction} onOpen={onOpen} />
      ))}
    </div>
  );
}

export const PluginBlockView = memo(function PluginBlockView({
  block,
  busy,
  onAction,
  onOpen,
}: {
  block: PluginBlock;
  busy: boolean;
  onAction: (actionId: string, context: { row?: string; form?: Record<string, string> }) => void;
  onOpen?: ((where: PluginOpen) => void) | undefined;
}): ReactNode {
  switch (block.type) {
    case "text":
      return (
        <p className={`text-sm whitespace-pre-wrap wrap-anywhere ${block.tone === "muted" ? "text-muted" : "text-fg"}`}>{block.text}</p>
      );

    case "notice":
      return (
        <div
          className={`rounded-md border px-3 py-2 text-sm ${
            block.tone === "danger" ? "border-edge-strong text-fg" : "border-edge text-muted"
          }`}
        >
          {block.text}
        </div>
      );

    case "list":
      return block.rows.length === 0 ? (
        <Empty>{block.empty || "Nothing here."}</Empty>
      ) : (
        <ul className="flex flex-col">
          {block.rows.map((row) => (
            <Row key={row.id} row={row} busy={busy} onAction={onAction} onOpen={onOpen} />
          ))}
        </ul>
      );

    case "columns":
      return (
        <div className="flex flex-col gap-4 overflow-x-auto sm:flex-row">
          {block.columns.map((column, index) => (
            <section key={index} className="min-w-0 flex-1 sm:min-w-40">
              <h3 className={`mb-1.5 ${SETTINGS_HEADING}`}>{column.title}</h3>
              {column.rows.length === 0 ? (
                <p className="text-sm text-muted">—</p>
              ) : (
                <ul className="flex flex-col">
                  {column.rows.map((row) => (
                    <Row key={row.id} row={row} busy={busy} onAction={onAction} onOpen={onOpen} />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      );

    case "form":
      return <Form block={block} busy={busy} onAction={onAction} />;
  }
}, sameBlockProps);

const Row = memo(function Row({
  row,
  busy,
  onAction,
  onOpen,
}: {
  row: PluginRow;
  busy: boolean;
  onAction: (actionId: string, context: { row?: string }) => void;
  onOpen?: ((where: PluginOpen) => void) | undefined;
}): ReactNode {
  const [confirming, setConfirming] = useState<string | null>(null);
  const pending = row.actions.find((action) => action.id === confirming) ?? null;

  const where = onOpen !== undefined && row.open !== null ? row.open : null;

  const body = (
    <>
      <div className="flex min-w-0 items-baseline gap-2">
          {row.tone !== null && <Dot tone={row.tone === "ok" ? "on" : row.tone === "warn" ? "pending" : "off"} />}
          <span className="min-w-0 text-sm break-words">{row.title}</span>
          {row.badge !== null && (
            <span className="shrink-0 rounded px-1 text-2xs text-muted bg-fill">{row.badge}</span>
          )}
        </div>
        {row.subtitle !== null && <p className="text-xs break-words text-muted">{row.subtitle}</p>}
    </>
  );

  return (
    <li className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1.5 border-b border-edge py-2 last:border-b-0">
      {where === null ? (
        <div className="min-w-0 flex-1 basis-40">{body}</div>
      ) : (
        <button
          type="button"
          className="tap min-h-11 min-w-0 flex-1 basis-40 text-left"
          onClick={() => onOpen?.(where)}
        >
          {body}
        </button>
      )}
      {row.actions.length > 0 && (
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5">
          {pending !== null ? (
            <>
              <span className="text-xs text-muted">{pending.confirm}</span>
              <Button
                tone={pending.tone === "destructive" ? "destructive" : "plain"}
                size="sm"
                className="[@media(pointer:coarse)]:min-h-11"
                disabled={busy}
                onClick={() => {
                  setConfirming(null);
                  onAction(pending.id, { row: row.id });
                }}
              >
                {pending.label}
              </Button>
              <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setConfirming(null)}>
                Cancel
              </Button>
            </>
          ) : (
            row.actions.map((action) =>
              action.confirm !== null && action.tone === "destructive" ? (
                <DangerButton
                  key={action.id}
                  icon={Trash2}
                  size="sm"
                  className="[@media(pointer:coarse)]:min-h-11"
                  disabled={busy}
                  onClick={() => setConfirming(action.id)}
                >
                  {action.label}
                </DangerButton>
              ) : (
                <Button
                  key={action.id}
                  size="sm"
                  className="[@media(pointer:coarse)]:min-h-11"
                  tone={action.tone === "destructive" ? "destructive" : "plain"}
                  disabled={busy}
                  onClick={() => (action.confirm === null ? onAction(action.id, { row: row.id }) : setConfirming(action.id))}
                >
                  {action.label}
                </Button>
              ),
            )
          )}
        </div>
      )}
    </li>
  );
}, sameRowProps);

function Form({
  block,
  busy,
  onAction,
}: {
  block: Extract<PluginBlock, { type: "form" }>;
  busy: boolean;
  onAction: (actionId: string, context: { form: Record<string, string> }) => void;
}): ReactNode {
  const [values, setValues] = useState<Record<string, string>>(() => seedForm(block.fields));
  const set = (key: string, value: string): void => setValues((held) => ({ ...held, [key]: value }));

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onAction(block.action, { form: values });
      }}
    >
      {block.fields.map((field) => (
        <FormField
          key={field.key}
          field={field}
          value={Object.hasOwn(values, field.key) ? (values[field.key] ?? "") : ""}
          onChange={(value) => set(field.key, value)}
        />
      ))}
      <div>
        <Button type="submit" tone="primary" disabled={busy}>
          {busy ? <Spinner /> : block.submit}
        </Button>
      </div>
    </form>
  );
}

function FormField({
  field,
  value,
  onChange,
}: {
  field: PluginField;
  value: string;
  onChange: (value: string) => void;
}): ReactNode {
  if (field.kind === "toggle") {
    return (
      <div>
        <Group footer={field.help ?? undefined}>
          <SwitchRow
            title={field.label}
            on={value === "true"}
            onToggle={() => onChange(value === "true" ? "false" : "true")}
          />
        </Group>
      </div>
    );
  }

  if (field.kind === "select") {
    const chosen = field.options.find((option) => option.value === value) ?? null;
    return (
      <Field label={field.label} hint={field.help ?? undefined}>
        {({ id, labelledBy, describedBy }) => (
          <Dropdown
            id={id}
            labelledBy={labelledBy}
            describedBy={describedBy}
            items={field.options.map((option) => ({ value: option.value, label: option.label || option.value }))}
            value={value}
            onChange={onChange}
            trigger={
              <span className={`min-w-0 truncate ${chosen === null && value.length === 0 ? "text-muted" : ""}`}>
                {chosen?.label || chosen?.value || value || field.placeholder || "Choose"}
              </span>
            }
          />
        )}
      </Field>
    );
  }

  return (
    <Field label={field.label} hint={field.help ?? undefined}>
      {({ id, describedBy }) => (
        <input
          id={id}
          aria-describedby={describedBy}
          type={field.kind === "password" ? "password" : field.kind === "number" ? "number" : "text"}
          className={FIELD}
          value={value}
          placeholder={field.placeholder ?? undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

function samePluginRow(a: PluginRow, b: PluginRow): boolean {
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.subtitle === b.subtitle &&
    a.badge === b.badge &&
    a.tone === b.tone &&
    sameOpen(a.open, b.open) &&
    a.actions.length === b.actions.length &&
    a.actions.every((action, index) => {
      const other = b.actions[index];
      return (
        other !== undefined &&
        action.id === other.id &&
        action.label === other.label &&
        action.tone === other.tone &&
        action.confirm === other.confirm
      );
    })
  );
}

function samePluginBlock(a: PluginBlock, b: PluginBlock): boolean {
  if (a === b) return true;
  if (a.type !== b.type) return false;
  switch (a.type) {
    case "text": {
      const other = b as Extract<PluginBlock, { type: "text" }>;
      return a.text === other.text && a.tone === other.tone;
    }
    case "notice": {
      const other = b as Extract<PluginBlock, { type: "notice" }>;
      return a.text === other.text && a.tone === other.tone;
    }
    case "list": {
      const other = b as Extract<PluginBlock, { type: "list" }>;
      return a.empty === other.empty && sameEach(a.rows, other.rows, samePluginRow);
    }
    case "columns": {
      const other = b as Extract<PluginBlock, { type: "columns" }>;
      return (
        a.columns.length === other.columns.length &&
        a.columns.every((column, index) => {
          const twin = other.columns[index];
          return twin !== undefined && column.title === twin.title && sameEach(column.rows, twin.rows, samePluginRow);
        })
      );
    }
    case "form": {
      const other = b as Extract<PluginBlock, { type: "form" }>;
      return (
        a.action === other.action &&
        a.submit === other.submit &&
        a.fields.length === other.fields.length &&
        a.fields.every((field, index) => {
          const twin = other.fields[index];
          return twin !== undefined && sameField(field, twin);
        })
      );
    }
  }
}

function sameOpen(a: PluginOpen | null, b: PluginOpen | null): boolean {
  if (a === null || b === null) return a === b;
  if ("session" in a) return "session" in b && a.session === b.session;
  return !("session" in b);
}

function sameField(a: PluginField, b: PluginField): boolean {
  return (
    a.key === b.key &&
    a.label === b.label &&
    a.kind === b.kind &&
    a.value === b.value &&
    a.placeholder === b.placeholder &&
    a.help === b.help &&
    a.options.length === b.options.length &&
    a.options.every((option, index) => {
      const other = b.options[index];
      return other !== undefined && option.value === other.value && option.label === other.label;
    })
  );
}

function sameRowProps(
  a: { row: PluginRow; busy: boolean; onAction: unknown; onOpen?: unknown },
  b: { row: PluginRow; busy: boolean; onAction: unknown; onOpen?: unknown },
): boolean {
  return (
    a.busy === b.busy && a.onAction === b.onAction && a.onOpen === b.onOpen && samePluginRow(a.row, b.row)
  );
}

function sameBlockProps(
  a: { block: PluginBlock; busy: boolean; onAction: unknown; onOpen?: unknown },
  b: { block: PluginBlock; busy: boolean; onAction: unknown; onOpen?: unknown },
): boolean {
  return (
    a.busy === b.busy && a.onAction === b.onAction && a.onOpen === b.onOpen && samePluginBlock(a.block, b.block)
  );
}
