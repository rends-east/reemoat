import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import xtermCss from "@xterm/xterm/css/xterm.css?inline";
import { withoutCursorRules } from "./terminalLook";

// Loaded only when the side terminal opens, so xterm is its own chunk and nothing else pays for it (Q3.757).

let installed = false;

/** Once per document; xterm's rules that change the mouse are dropped on the way in. */
export function installTerminalCss(): void {
  if (installed) return;
  installed = true;
  const style = document.createElement("style");
  style.textContent = withoutCursorRules(xtermCss);
  document.head.append(style);
}

export { FitAddon, Terminal };
