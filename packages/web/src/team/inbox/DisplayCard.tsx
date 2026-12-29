import { useEffect, type ReactNode, type RefObject } from "react";
import { FormGroup, FormRow, Popover, QuietPick, Skeleton, Stack, Switch } from "@reemoat/ui";
import { useApp } from "../context";
import { go, href } from "../route";
import { NOTIFY, notifyOn, type NotifyKey } from "../settings/notify";
import { ROWS_SHOWN, setDisplay, useDisplay } from "./display";

const rowsWords = (rows: number): string => (rows === 0 ? "All" : String(rows));

/** How the inbox is drawn here, then what it is told about. */
export function DisplayCard({ anchor, onClose }: { anchor: RefObject<Element | null>; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const workspace = state.workspace?.id ?? "";
  const display = useDisplay(workspace);
  const held = state.preferences;
  useEffect(() => {
    void store.box.loadPreferences();
  }, [store]);
  const flag = (label: string, key: "compact" | "count" | "badge"): ReactNode => (
    <FormRow label={label}>
      <Switch label={label} on={display[key]} onChange={(next) => setDisplay(workspace, { [key]: next })} />
    </FormRow>
  );
  const keys = (Object.keys(NOTIFY) as NotifyKey[]).filter((key) => key !== "squad_handoffs" || notifyOn(held, "comments"));
  return (
    <Popover anchor={anchor} align="right" label="Display" holds="rows" width="20rem" onClose={onClose}>
      <Stack gap="m">
        <FormGroup>
          <FormRow label="Rows shown">
            <QuietPick
              label="Rows shown"
              value={String(display.rows)}
              items={ROWS_SHOWN.map((one) => ({ value: String(one), label: rowsWords(one) }))}
              onChange={(next) => setDisplay(workspace, { rows: ROWS_SHOWN.find((one) => String(one) === next) ?? 5 })}
              look="words"
              align="right"
              trigger={<span>{rowsWords(display.rows)}</span>}
            />
          </FormRow>
          {flag("Compact rows", "compact")}
          {flag("Unread count", "count")}
          {flag("Unread badge on Work", "badge")}
        </FormGroup>
        <FormGroup title="Notify me about">
          {held === null ? (
            <Skeleton rows={4} />
          ) : (
            keys.map((key) => (
              <FormRow key={key} label={NOTIFY[key]}>
                <Switch label={NOTIFY[key]} on={notifyOn(held, key)} onChange={(next) => void store.box.prefer({ [key]: next ? "all" : "muted" })} />
              </FormRow>
            ))
          )}
          <FormRow kind="act" label="All notification settings" onPress={() => (onClose(), go(href.setting("notifications")))} />
        </FormGroup>
      </Stack>
    </Popover>
  );
}
