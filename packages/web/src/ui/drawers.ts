let diagrams = 0;

export async function diagram(source: string, into: HTMLElement): Promise<void> {
  const { default: mermaid } = await import("mermaid");
  const dark = document.documentElement.dataset["theme"] === "dark";
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral", fontFamily: "inherit" });
  const id = `te-diagram-${(diagrams += 1)}`;
  try {
    const { svg } = await mermaid.render(id, source);
    into.innerHTML = svg;
  } finally {
    document.getElementById(`d${id}`)?.remove();
  }
}

export async function formula(source: string, into: HTMLElement): Promise<void> {
  const [{ default: katex }] = await Promise.all([import("katex"), import("katex/dist/katex.min.css")]);
  katex.render(source, into, { displayMode: true, throwOnError: true, trust: false });
}
