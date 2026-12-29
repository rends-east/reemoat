import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { FileList } from "../fileUi";
import type { TeamFile } from "../types";

/** A file named in the text, fetched by ticket like every other. */
export function Attached({ id, name }: { id: string; name: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [file, setFile] = useState<TeamFile | "missing" | null>(null);
  useEffect(() => {
    let live = true;
    store.client.file(w, id).then(
      (found) => live && setFile(found),
      () => live && setFile("missing"),
    );
    return () => {
      live = false;
    };
  }, [store, w, id]);
  if (file === null) return <span className="text-faint">{name || "File"}…</span>;
  if (file === "missing") return <span className="text-faint italic">{name || "A file"} is no longer here</span>;
  return <FileList files={[file]} readOnly />;
}
