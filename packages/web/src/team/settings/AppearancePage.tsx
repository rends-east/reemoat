import { RotateCcw } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";
import { Button, FormGroup, FormRow, QuietPick, Switch } from "@reemoat/ui";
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
  const named = (key: "lines" | "width" | "density" | "mono") => (value: string): string => (NAMES[key] as Record<string, string>)[value]!;
  const modes = APPEARANCES.map((one) => ({ value: one.value, label: one.value === "system" ? "System" : one.label }));
  const pick = (label: string, key: "text" | "read" | "mono" | "lines" | "width" | "density", words: (value: string) => string): ReactNode => (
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
          <FormRow label="Mode">
            <QuietPick label="Mode" look="words" align="right" value={chosen} items={modes} onChange={chooseAppearance} trigger={modes.find((one) => one.value === chosen)?.label} />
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
          {pick("Line height", "lines", named("lines"))}
          {pick("Code font", "mono", named("mono"))}
        </FormGroup>
      </SettingsGroup>
      <SettingsGroup title="Layout">
        <FormGroup>
          {pick("Page width", "width", named("width"))}
          {pick("Density", "density", named("density"))}
        </FormGroup>
      </SettingsGroup>
    </SettingsBody>
  );
}
