const TIME: KeyframeAnimationOptions = { duration: 260, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" };

const cardOf = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`);

export function takeOff(ids: readonly string[]): () => void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const held = ids.flatMap((id) => {
    const card = cardOf(id);
    return card === null ? [] : [{ id, box: card.getBoundingClientRect(), copy: card.cloneNode(true) as HTMLElement }];
  });
  const fly = (): void => {
    for (const { id, box, copy } of held) {
      const card = cardOf(id);
      if (card === null) continue;
      const to = card.getBoundingClientRect();
      if (Math.abs(to.left - box.left) < 1 && Math.abs(to.top - box.top) < 1) continue;
      copy.removeAttribute("data-card");
      copy.setAttribute("aria-hidden", "true");
      copy.setAttribute("inert", "");
      Object.assign(copy.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, margin: "0", zIndex: "60", pointerEvents: "none" });
      document.body.append(copy);
      card.style.visibility = "hidden";
      const land = (): void => {
        copy.remove();
        card.style.visibility = "";
      };
      copy.animate([{ transform: "none" }, { transform: `translate(${to.left - box.left}px, ${to.top - box.top}px)` }], TIME).finished.then(land, land);
    }
  };
  return () => void window.requestAnimationFrame(() => window.requestAnimationFrame(fly));
}
