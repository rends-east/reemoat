import { RotateCcw } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";
import { Button, FormGroup, FormRow, QuietPick, Segments, Switch } from "@reemoat/ui";
import { subscribeTheme } from "../../theme";
import { appearance, APPEARANCES, chooseAppearance } from "../account/appearance";
import { currentLook, DEFAULT_LOOK, LOOK_CHOICES, lookIsDefault, setLook, subscribeLook } from "../account/look";
import { SettingsBody, SettingsGroup } from "./kit";

const NAMES = {
  lines: { compact: "Compact", default: "Default", relaxed: "Relaxed" },
  width: { standard: "Standard", wide: "Wide", full: "Full" },
  density: { compact: "Compact", default: "Default", comfortable: "Comfortable" },
  mono: { system: "System", menlo: "Menlo", courier: "Courier" },
} as const;

export function AppearancePage(): ReactNode {
  const chosen = useSyncExternalStore(subscribeTheme, appearance);
  const look = useSyncExternalStore(subscribeLook, currentLook);
  const segments = <K extends "lines" | "width" | "density">(label: string, key: K): ReactNode => (
    <FormRow label={label} long>
      <Segments<string> label={label} items={LOOK_CHOICES[key].map((value) => ({ value, label: (NAMES[key] as Record<string, string>)[value]! }))} value={look[key]} onChange={(next) => setLook({ [key]: next })} />
    </FormRow>
  );
  const pick = (label: string, key: "text" | "read" | "mono", words: (value: string) => string): ReactNode => (
    <FormRow label={label}>
      <QuietPick<string> label={label} look="words" align="right" value={look[key]} items={LOOK_CHOICES[key].map((value) => ({ value, label: words(value) }))} onChange={(next) => setLook({ [key]: next })} trigger={words(look[key])} />
    </FormRow>
  );
  return (
    <SettingsBody
      title="Appearance"
      scope="This device only"
      actions={
        <Button
          size="sm"
          kind="quiet"
          icon={RotateCcw}
          disabled={lookIsDefault(look) && chosen === "light"}
          onClick={() => {
            setLook(DEFAULT_LOOK);
            chooseAppearance("light");
          }}
        >
          Reset to defaults
        </Button>
      }
    >
      <SettingsGroup>
        <FormGroup>
          <FormRow label="Mode" long>
            <Segments label="Mode" items={APPEARANCES.map((one) => ({ value: one.value, label: one.value === "system" ? "System" : one.label }))} value={chosen} onChange={chooseAppearance} />
          </FormRow>
          <FormRow label="Increase contrast">
            <Switch label="Increase contrast" on={look.contrast === "more"} onChange={(on) => setLook({ contrast: on ? "more" : "system" })} />
          </FormRow>
        </FormGroup>
      </SettingsGroup>
      <SettingsGroup title="Text">
        <FormGroup>
          {pick("Text size", "text", (value) => value)}
          {pick("Reading text", "read", (value) => (value === "same" ? "Same as interface" : value))}
          {segments("Line height", "lines")}
          {pick("Code font", "mono", (value) => (NAMES.mono as Record<string, string>)[value]!)}
        </FormGroup>
      </SettingsGroup>
      <SettingsGroup title="Layout">
        <FormGroup>
          {segments("Page width", "width")}
          {segments("Density", "density")}
        </FormGroup>
      </SettingsGroup>
    </SettingsBody>
  );
}
