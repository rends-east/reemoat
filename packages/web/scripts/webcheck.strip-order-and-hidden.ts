import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe order and the hidden set a machine remembers for its strip\n");
{
  {
    // One Check again per card: for this stance it asks the daemon to measure the start again rather than only re-reading.
    const card = stripComments(readFileSync(new URL("../src/ui/settings/AgentsPanel.tsx", import.meta.url), "utf8"));
    check(
      "and so does the card that says so",
      [
        /const refused = wholeAgent && stance === "start_refused";/.test(card),
        /if \(!refused\) \{\s*onChanged\(\);\s*return;\s*\}[\s\S]{0,400}recheckAgent\(agent\.id\)/.test(card),
        /<RecheckButton onClick=\{recheck\} busy=\{checking \|\| rechecking\} \/>/.test(card),
        (card.match(/recheckAgent\(/g) ?? []).length,
      ],
      [true, true, true, 1],
    );
  }
  check(
    "and the verb it calls is the daemon's own re-check route",
    /recheckAgent\([\s\S]{0,200}\/agent-auth\/\$\{encodeURIComponent\(agent\)\}\/recheck/.test(
      stripComments(readFileSync(new URL("../src/daemon.ts", import.meta.url), "utf8")),
    ),
    true,
  );
  {
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    const layered = /@layer base \{\s*button \{\s*touch-action: manipulation;/.test(css);
    const bare = /\n button \{\n  touch-action/.test(css.replace(/\r/g, ""));
    check(
      "the button touch-action default is layered, so a utility can still win",
      [layered, bare],
      [true, false],
    );
  }
}

