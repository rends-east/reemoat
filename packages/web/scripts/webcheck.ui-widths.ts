import { check } from "./webcheck.env.js";

const { fitColumns } = await import("../../ui/src/tableModel.js");
const sum = (widths: readonly number[]) => widths.reduce((one, two) => one + two, 0);
const whole = (fit: { widths: number[]; gap: number }) => Math.round(sum(fit.widths) + fit.gap * (fit.widths.length - 1));

const roomy = fitColumns([{ need: 220 }, { need: 227 }, { need: 83 }, { need: 42 }], 945, 16);
check("a table fills its width with one gap, and columns no wider than what they hold", [whole(roomy), roomy.widths.map(Math.round), Math.round(roomy.gap)], [945, [220, 227, 83, 42], 124]);
const wide = fitColumns([{ need: 100 }, { need: 80 }, { need: 40 }], 1400, 16);
check("the gap stops at its most, the rest goes after the first", [whole(wide), Math.round(wide.gap), wide.widths.slice(1).map(Math.round)], [1400, 128, [80, 40]]);
const huge = fitColumns([{ need: 2000 }, { need: 900 }, { need: 80 }, { need: 42 }], 900, 16);
check("a huge text pushes nobody out", [whole(huge), huge.widths.slice(2).map(Math.round), huge.gap >= 24, (huge.widths[1] ?? 0) <= 257], [900, [80, 42], true, true]);
const tight = fitColumns([{ need: 300 }, { need: 250 }, { need: 90 }, { need: 42 }], 560, 16);
check("where room is short the widest gives way and the last keeps its words", [whole(tight), Math.round(tight.gap), Math.round(tight.widths[3] ?? 0), (tight.widths[0] ?? 0) >= 160], [560, 24, 42, true]);
