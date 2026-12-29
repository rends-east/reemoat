import { useState, type ReactNode } from "react";

/** What files may be dropped on; ringed while they are over it. */
export function DropZone({ onFiles, children }: { onFiles: (transfer: DataTransfer) => void; children: ReactNode }): ReactNode {
  const [over, setOver] = useState(false);
  return (
    <div
      className={over ? "rounded-sheet outline-2 outline-focus" : ""}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onFiles(event.dataTransfer);
      }}
    >
      {children}
    </div>
  );
}
