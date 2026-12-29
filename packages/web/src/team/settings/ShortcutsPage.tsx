import { useState, type ReactNode } from "react";
import { SearchInput } from "@reemoat/ui";
import { ShortcutList } from "../shell/Help";
import { SettingsBody } from "./kit";

export function ShortcutsPage(): ReactNode {
  const [query, setQuery] = useState("");
  return (
    <SettingsBody title="Shortcuts">
      <SearchInput label="Search actions" placeholder="Search actions" value={query} onChange={setQuery} />
      <ShortcutList query={query} />
    </SettingsBody>
  );
}
