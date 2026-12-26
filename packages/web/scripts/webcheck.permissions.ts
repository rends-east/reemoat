import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

// Q2.244 names the three switches, Q3.675 how each is drawn: every one of them shows what the server last said.

const between = (text: string, start: string, end: string): string => {
  const at = text.indexOf(start);
  return at < 0 ? "" : text.slice(at, text.indexOf(end, at + start.length));
};

process.stdout.write("\nthe account's switch, at the head of Machines\n");
{
  const React = await import("react");
  // tsx compiles these with the classic JSX runtime (the root tsconfig names no jsx), so rendering needs a global React.
  (globalThis as Record<string, unknown>)["React"] = React;
  const { createElement: h } = React;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SwitchRow } = await import("../src/ui/bits.js");

  const row = (over: Partial<Parameters<typeof SwitchRow>[0]> = {}): string =>
    renderToStaticMarkup(h(SwitchRow, { title: "Agent messaging", on: true, onToggle: () => {}, ...over }));
  const waiting = row({ busy: true });
  check(
    "a switch whose write is out stays where the server left it, says it is busy and cannot be pressed again",
    [/aria-checked="true"/.test(waiting), /aria-busy="true"/.test(waiting), /disabled=""/.test(waiting)],
    [true, true, true],
  );
  check("at rest it claims no wait and can be pressed", [/aria-busy/.test(row()), /disabled=""/.test(row())], [false, false]);
  check("a refused one cannot be pressed either", /disabled=""/.test(row({ disabled: true })), true);

  const bits = stripComments(srcFile("ui/bits.tsx"));
  const fn = between(bits, "export function SwitchRow(", "\n}\n");
  report("the switch row was found", fn.length > 300, `${fn.length} chars`);
  check("the press only asks: the row holds no state of its own to flip", [/useState/.test(fn), /onClick=\{onToggle\}/.test(fn)], [false, true]);

}

process.stdout.write("\nthe settings rails draw the chosen row inset and rounded\n");
{
  const bits = stripComments(srcFile("ui/bits.tsx"));
  const row = between(bits, "export function RailRow(", "\n}\n");
  check(
    "a rounded fill with its own inset, the chosen one raised and the others only hinted at on hover",
    [/rounded-lg/.test(row), /\bpx-3\b/.test(row), /active \? "bg-raised" : "hover:bg-raised\/50"/.test(row), /\bpx-4\b/.test(row)],
    [true, true, true, false],
  );
}

