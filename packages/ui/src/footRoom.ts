const ROOM = 60;

export function watchFoot(page: HTMLElement): () => void {
  const boxes = (): HTMLElement[] => [page, ...page.querySelectorAll<HTMLElement>("[data-empty-page]")];
  const resize = new ResizeObserver(() => mark());
  const mark = (): void => {
    for (const box of boxes()) {
      resize.observe(box);
      for (const child of box.children) resize.observe(child);
      const held = box.hasAttribute("data-long") ? (ROOM / 16) * parseFloat(getComputedStyle(document.documentElement).fontSize) : 0;
      box.toggleAttribute("data-long", box.scrollHeight - held > box.clientHeight + 1);
    }
  };
  const mutation = new MutationObserver(mark);
  mutation.observe(page, { childList: true, subtree: true });
  mark();
  return () => {
    resize.disconnect();
    mutation.disconnect();
  };
}
