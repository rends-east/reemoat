import { Button, Spinner, Text } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function PdfBody({ url, name, onSave, refused }: { url: string; name: string; onSave: () => Promise<void>; refused: (cause: unknown) => void }): ReactNode {
  const [held, setHeld] = useState<string | null>(null);
  const told = useRef(refused);
  told.current = refused;
  const can = navigator.pdfViewerEnabled !== false;
  useEffect(() => {
    if (!can) return undefined;
    let live = true;
    let made: string | null = null;
    fetch(url)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error("The file could not be read. Try again."))))
      .then(
        (blob) => {
          if (!live) return;
          made = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
          setHeld(made);
        },
        (cause: unknown) => live && told.current(cause),
      );
    return () => {
      live = false;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [url, can]);
  if (!can) {
    return (
      <div className="fv-sheet">
        <div className="fv-middle">
          <Text>This browser cannot show a PDF here.</Text>
          <Button kind="secondary" size="md" onClick={() => void onSave()}>Download</Button>
        </div>
      </div>
    );
  }
  return held === null ? <div className="fv-middle"><Spinner /></div> : <iframe aria-label={name} src={`${held}#navpanes=0&view=FitH`} className="fv-frame" />;
}
