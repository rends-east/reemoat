import { useEffect, useRef, useState, type ReactNode } from "react";
import { diagram, formula } from "./drawers";

export function Drawing({ kind, source }: { kind: "diagram" | "formula"; source: string }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const into = document.createElement("div");
    setWrong(null);
    (kind === "formula" ? formula(source, into) : diagram(source, into)).then(
      () => live && box.current?.replaceChildren(into),
      (cause: unknown) => live && setWrong(cause instanceof Error ? cause.message.split("\n")[0]! : "This cannot be drawn."),
    );
    return () => {
      live = false;
    };
  }, [kind, source]);
  return (
    <div className="md-drawn overflow-x-auto">
      <div ref={box} />
      {wrong !== null && (
        <>
          <pre>{source}</pre>
          <p className="md-wrong">{wrong}</p>
        </>
      )}
    </div>
  );
}
