// Engines without scroll-driven animations get one shared observer that marks a cut line with `data-cut`.
if (typeof document !== "undefined" && typeof CSS !== "undefined" && !CSS.supports("animation-timeline: scroll()")) {
  const seen = new WeakSet<Element>();
  const mark = (box: Element): void => {
    if (box instanceof HTMLElement) box.toggleAttribute("data-cut", box.scrollWidth > box.clientWidth + 1);
  };
  const resize = new ResizeObserver((entries) => entries.forEach((entry) => mark(entry.target)));
  const sweep = (): void => {
    for (const box of document.querySelectorAll(".truncate")) {
      if (seen.has(box)) continue;
      seen.add(box);
      resize.observe(box);
      mark(box);
    }
  };
  new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  sweep();
}
export {};
