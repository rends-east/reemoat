if (typeof document !== "undefined" && document.body !== null && typeof ResizeObserver !== "undefined") {
  const root = document.documentElement;
  const holder = document.createElement("div");
  const line = document.createElement("div");
  holder.setAttribute("aria-hidden", "true");
  holder.style.cssText = "position:absolute;top:0;left:0;width:1rem;visibility:hidden;pointer-events:none";
  line.style.cssText = "font-size:1px;line-height:1;width:max-content";
  line.textContent = "0";
  holder.append(line);
  document.body.append(holder);
  const measure = (): void => {
    root.style.setProperty("--least-letters", String(Math.max(1, line.getBoundingClientRect().height)));
    root.style.setProperty("--letters-scale", String(holder.getBoundingClientRect().width / 16));
  };
  measure();
  new ResizeObserver(measure).observe(holder);
}
export {};
