import { Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { formatBytes } from "../../paths";
import { Button, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { day } from "../parts";
import type { KeptFolder } from "../types";
import { Part } from "./Part";

/** Working folders runs left on the machine; nothing is shown where there are none. */
export function Kept({ machineId }: { machineId: string }): ReactNode {
  const { store } = useApp();
  const [copies, setCopies] = useState<KeptFolder[]>([]);
  const [armed, setArmed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    store.client
      .kept(machineId)
      .then((all) => !gone && setCopies(all))
      .catch(() => {
        // A daemon that keeps no list has nothing to show.
      });
    return () => {
      gone = true;
    };
  }, [store, machineId]);
  if (copies.length === 0) return null;
  return (
    <Part title="Folders left behind">
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      <ul>
        {copies.map((one) => (
          <li key={one.name} className="border-b border-edge py-2 last:border-b-0">
            <p className="text-sm wrap-anywhere">
              {one.task || one.name}
              {one.branch !== "" && <code className="ml-2 text-xs text-muted">{one.branch}</code>}
            </p>
            <p className="text-xs text-faint wrap-anywhere">{[one.name, formatBytes(one.bytes), `since ${day(one.since)}`, one.why.replaceAll("_", " ")].filter(Boolean).join(" · ")}</p>
            <TwoStep
              align="end"
              armed={armed === one.name}
              onArm={(next) => setArmed(next ? one.name : null)}
              question="Remove this folder?"
              consequence="Work in it that was not committed is deleted."
              act={{ label: "Remove folder", icon: Trash2, danger: true }}
              onAct={async () => {
                setError(null);
                setCopies(await store.client.removeKept(machineId, one.name));
                setArmed(null);
              }}
              onFailure={(cause) => setError(errorText(cause))}
              rest={
                <Button size="sm" tone="ghost" ariaLabel={`Remove the folder ${one.name}`} onClick={() => setArmed(one.name)}>
                  Remove
                </Button>
              }
            />
          </li>
        ))}
      </ul>
    </Part>
  );
}
