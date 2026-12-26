import { useSyncExternalStore, type ReactNode } from "react";
import { subscribeTheme } from "../../theme";
import { appearance, APPEARANCES, chooseAppearance } from "../account/appearance";
import { Segments, SettingRow, SettingsBody, SettingsCard, SettingsGroup } from "./kit";

export function AppearancePage(): ReactNode {
  const chosen = useSyncExternalStore(subscribeTheme, appearance);
  return (
    <SettingsBody title="Appearance" scope="This device only">
      <SettingsGroup>
        <SettingsCard>
          <SettingRow label="Mode" note="Light, dark, or whatever this device is set to.">
            <Segments label="Mode" items={APPEARANCES.map((one) => ({ value: one.value, label: one.value === "system" ? "System" : one.label }))} value={chosen} onChange={chooseAppearance} />
          </SettingRow>
        </SettingsCard>
      </SettingsGroup>
    </SettingsBody>
  );
}
