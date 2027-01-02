import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import xtermCss from "@xterm/xterm/css/xterm.css?inline";
import { withoutCursorRules } from "./terminalLook";

let installed = false;

export function installTerminalCss(): void {
  if (installed) return;
  installed = true;
  const style = document.createElement("style");
  style.textContent = withoutCursorRules(xtermCss);
  document.head.append(style);
}

export { FitAddon, Terminal };
