import { useState, type ReactNode } from "react";
import { CheckRow, FormGroup, FormRow, Stack } from "@reemoat/ui";

export const title = "Rows with a tick";

export default function Ticks(): ReactNode {
  const [on, setOn] = useState<readonly string[]>(["app"]);
  const tick = (key: string) => (next: boolean) => setOn(next ? [...on, key] : on.filter((one) => one !== key));
  return (
    <Stack gap="s" align="stretch">
      <FormGroup title="In a card">
        <FormRow kind="check" label="The whole row ticks it" checked={on.includes("app")} onChange={tick("app")} />
        <FormRow kind="check" label="With words at the right" aside="Web app" checked={on.includes("web")} onChange={tick("web")} />
        <FormRow kind="check" label="A name far too long for one line, which wraps under itself and keeps the tick where it stands" checked={on.includes("long")} onChange={tick("long")} />
        <FormRow kind="check" label="Listed already" checked disabled onChange={() => {}} />
      </FormGroup>
      <div>
        <CheckRow plain label="In a popover's list" checked={on.includes("a")} onChange={tick("a")} />
        <CheckRow plain label="Another" checked={on.includes("b")} onChange={tick("b")} />
      </div>
    </Stack>
  );
}
