import { useState, type ReactNode } from "react";
import { FIELD } from "../../ui/bits";
import { ShortcutList } from "../shell/Help";
import { SettingsBody } from "./kit";

export function ShortcutsPage(): ReactNode {
  const [query, setQuery] = useState("");
  return (
    <SettingsBody title="Shortcuts" scope="This device only" note="The keys this page listens for.">
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search actions" placeholder="Search actions..." className={`mb-6 w-full ${FIELD}`} />
      <ShortcutList query={query} />
    </SettingsBody>
  );
}
