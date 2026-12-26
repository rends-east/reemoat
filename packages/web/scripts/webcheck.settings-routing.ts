import { readFileSync, readdirSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

// Imports settings.ts, never router.ts: router.ts reads window.location and installs a popstate listener when it loads.

process.stdout.write("\nwhich settings screen a URL names\n");
{

  // One placeholder row per settings list, at the height of the row it stands in for (Q3.548).
  const bitsSrc = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
  check("SkeletonRow takes no count", /export function SkeletonRow\(\{ tall = false \}: \{ tall\?: boolean \} = \{\}\): ReactNode/.test(bitsSrc), true);
  check("only a height, in the two settings-row sizes", /tall \? "min-h-14" : "min-h-11"/.test(bitsSrc), true);
  check("and stands the list in as busy, with the bar hidden", /aria-busy="true"[\s\S]{0,200}aria-hidden="true"/.test(bitsSrc), true);
  const settingsDir = new URL("../src/ui/settings/", import.meta.url);
  const twoInARow = readdirSync(settingsDir)
    .filter((name) => name.endsWith(".tsx"))
    .filter((name) => /<SkeletonRow[^>]*\/>\s*<SkeletonRow[^>]*\/>|\.map\([^)]*<SkeletonRow/.test(stripComments(readFileSync(new URL(name, settingsDir), "utf8"))));
  check("no settings list draws two placeholder rows", twoInARow, []);

  {
    const { unspokenFor, anyKeySet } = await import("../src/agents.js");
    const sys = (id: string, loginVia: string | null): unknown => ({ id, displayName: id, loginVia });
    const harness = (id: string, slots: { envName: string; set: boolean }[]): unknown => ({
      id,
      displayName: id,
      available: true,
      loggedIn: null,
      credentials: slots,
    });
    const built = [
      sys("anthropic", "claude"),
      sys("openai", "codex"),
      sys("moonshot", "kimi"),
      sys("openrouter", "opencode"),
      sys("byo:deepseek", null),
    ] as never;
    const machine = [
      harness("claude", [{ envName: "ANTHROPIC_API_KEY", set: true }]),
      harness("opencode", [{ envName: "OPENROUTER_API_KEY", set: false }]),
      harness("byo:gemini", [{ envName: "GEMINI_API_KEY", set: false }]),
    ] as never;
    check(
      "only a harness no provider speaks for gets a row of its own",
      unspokenFor(machine, built).map((one: { id: string }) => one.id),
      ["byo:gemini"],
    );
    check(
      "and a plugin that named its own harness gets no second row",
      unspokenFor(machine, [...(built as unknown as unknown[]), sys("byo:native", "byo:gemini")] as never).map(
        (one: { id: string }) => one.id,
      ),
      [],
    );
    check(
      "nor one with nowhere to put a key",
      unspokenFor([harness("byo:keyless", [])] as never, built).map((one: { id: string }) => one.id),
      [],
    );
    check(
      "and an unread listing offers nothing",
      [unspokenFor(machine, null).length, unspokenFor(null, built).length],
      [0, 0],
    );
    check(
      "a row says whether a key is saved, never whether anybody signed in",
      [
        anyKeySet(harness("a", [{ envName: "X", set: false }, { envName: "Y", set: true }]) as never),
        anyKeySet(harness("b", [{ envName: "X", set: false }]) as never),
      ],
      [true, false],
    );
  }

}

// TwoStep's rule is pinned here once, over the primitive; each site's own pin covers only what it still decides (Q3.552).
process.stdout.write("\nthe two-step confirmation is one primitive\n");
{
  const React = await import("react");
  // tsx compiles bits.tsx with the classic JSX runtime (the root tsconfig names no jsx), so rendering needs a global React.
  (globalThis as Record<string, unknown>)["React"] = React;
  const { createElement: h } = React;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { TwoStep, twoStepAct, TWO_STEP_BOX } = await import("../src/ui/bits.js");
  const { Trash2 } = await import("lucide-react");

  const draw = (over: Partial<Parameters<typeof TwoStep>[0]>): string =>
    renderToStaticMarkup(
      h(TwoStep, {
        armed: true,
        onArm: () => {},
        question: h("span", null, "Delete ", h("b", null, "ada"), " for good?"),
        act: { label: "Delete", danger: true, icon: Trash2 },
        onAct: () => Promise.resolve(),
        className: "mt-3",
        ...over,
      }),
    );

  // Drawn with a rest, as every site passes one: without it a resting control leaking into the armed arm is invisible.
  const rest = h("button", { type: "button" }, "Retire laptop");
  const armed = draw({ rest });
  const question = armed.indexOf("for good?");
  const act = armed.indexOf("Delete</button>");
  const cancel = armed.indexOf("Cancel</button>");
  check("the armed arm draws the question, the act and Cancel", [question >= 0, act >= 0, cancel >= 0], [true, true, true]);
  check("in that order", question < act && act < cancel, true);
  check("and Cancel is the last button in the box", armed.indexOf("<button", cancel), -1);
  check("and the resting control is not drawn while armed", armed.includes("Retire laptop"), false);
  const actTag = armed.slice(armed.lastIndexOf("<button", act), act);
  const cancelTag = armed.slice(armed.lastIndexOf("<button", cancel), cancel);
  check("the act is destructive and leads with its glyph", [/text-danger/.test(actTag), /<svg/.test(actTag)], [true, true]);
  check("and Cancel is plain, never filled", [/bg-fg/.test(cancelTag), /border-edge-strong/.test(cancelTag)], [false, true]);
  check("neither is disabled before the act is tapped", /disabled=""/.test(armed), false);
  const plain = draw({ act: { label: "Save limit" } });
  const plainAct = plain.slice(plain.lastIndexOf("<button", plain.indexOf("Save limit</button>")), plain.indexOf("Save limit</button>"));
  check("a plain act is outlined too, with no glyph and no red", [/<svg/.test(plainAct), /text-danger/.test(plainAct), /border-edge-strong/.test(plainAct)], [false, false, true]);
  const actTagOf = (markup: string, label: string): string => markup.slice(markup.lastIndexOf("<button", markup.indexOf(`${label}</button>`)), markup.indexOf(`${label}</button>`));
  const namedDanger = actTagOf(draw({ act: { label: "Revoke", danger: true, icon: Trash2, ariaLabel: "Revoke abc…" } }), "Revoke");
  const namedPlain = actTagOf(draw({ act: { label: "Revoke", ariaLabel: "Revoke abc…" } }), "Revoke");
  check("the act carries the caller's accessible name, on the danger arm and the plain one", [/aria-label="Revoke abc…"/.test(namedDanger), /aria-label="Revoke abc…"/.test(namedPlain)], [true, true]);
  const withCost = draw({ consequence: "Frees the name and a slot." });
  check("a consequence is drawn under the question, muted, inside its span", /for good\?<\/span><span class="block text-muted">Frees the name and a slot\.<\/span><\/span>/.test(withCost), true);

  const resting = draw({ armed: false, rest });
  const box = (markup: string): string => /^<div class="([^"]*)">/.exec(markup)?.[1] ?? "";
  check("the resting arm draws the caller's control and no question", [resting.includes("Retire laptop"), resting.includes("Cancel"), resting.includes("for good?")], [true, false, false]);
  check("and the box is the same element with the same classes in both arms", [box(armed).length > 0, box(armed) === box(resting)], [true, true]);
  check("with the caller's className appended to it", /\bmt-3$/.test(box(armed)), true);
  check("the box is drawn from the exported string", box(armed).startsWith(`${TWO_STEP_BOX} `), true);
  const led = { lead: h("i", null, "lead") };
  check("a lead is drawn first in both arms", [draw(led).startsWith(`<div class="${box(armed)}"><i>lead</i>`), draw({ ...led, armed: false, rest: h("b", null, "rest") }).startsWith(`<div class="${box(armed)}"><i>lead</i>`)], [true, true]);

  const questionClasses = (markup: string): string => /<span class="([^"]*)">/.exec(markup)?.[1] ?? "";
  check("unset packs from the start: no centring on the box, no growth on the question", [/justify-center/.test(box(armed)), /flex-1|basis-full/.test(questionClasses(armed))], [false, false]);
  const centred = draw({ align: "center" });
  check("center centres the box and puts the question on its own line", [/\bjustify-center\b/.test(box(centred)), /\bbasis-full text-center\b/.test(questionClasses(centred))], [true, true]);
  const ended = draw({ align: "end" });
  check("end lets the question grow so the answers sit at the end", [/justify-center/.test(box(ended)), /\bflex-1\b/.test(questionClasses(ended)), /basis-full/.test(questionClasses(ended))], [false, true, false]);

  const log: string[] = [];
  const hooks = {
    setBusy: (busy: boolean): void => void log.push(`busy:${busy}`),
    disarm: (): void => void log.push("disarm"),
    fail: (cause: unknown): void => void log.push(`fail:${String(cause)}`),
  };
  twoStepAct(undefined, hooks);
  check("a void act closes the question on the tap and never goes busy", log, ["disarm"]);
  log.length = 0;
  let settle!: () => void;
  const pending = new Promise<void>((resolve) => {
    settle = resolve;
  });
  twoStepAct(pending, hooks);
  check("a promise goes busy at once and closes nothing yet", log, ["busy:true"]);
  settle();
  await pending;
  check("and on the 200 the wait ends and only then the question closes", log, ["busy:true", "busy:false", "disarm"]);
  log.length = 0;
  let refuse!: (cause: unknown) => void;
  const failing = new Promise<void>((_, reject) => {
    refuse = reject;
  });
  twoStepAct(failing, hooks);
  refuse(new Error("boom"));
  await failing.catch(() => undefined);
  check("and a rejection ends the wait, says why, and leaves the question standing", log, ["busy:true", "busy:false", "fail:Error: boom"]);

  const bits = stripComments(readFileSync(new URL("../src/ui/bits.tsx", import.meta.url), "utf8"));
  const primitive = bits.slice(bits.indexOf("export function TwoStep("), bits.indexOf("export const SHEET_PANEL"));
  check("the component runs its act through the protocol", /twoStepAct\(onAct\(\), \{\s*setBusy,\s*disarm: \(\) => onArm\(false\),/.test(primitive), true);
  check("and a failure defaults to a toast with errorText's sentence", /fail: onFailure \?\? \(\(cause\) => toast\("error", errorText\(cause\)\)\)/.test(primitive), true);
  check("both act arms are refused while busy or disabled", (primitive.match(/disabled=\{busy \|\| disabled\} onClick=\{run\}/g) ?? []).length, 2);
  check("Cancel is refused while busy, puts the flag back, and names no tone", /<Button size=\{size\} disabled=\{busy\} onClick=\{\(\) => onArm\(false\)\}>\s*Cancel\s*<\/Button>/.test(primitive), true);
  check("the act's label is the spinner while busy", /const label = busy \? <Spinner \/> : act\.label;/.test(primitive), true);
  check("and the primitive never arms itself", /onArm\(true\)/.test(primitive), false);

}

