import type { ReactNode } from "react";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { useLimits } from "./hooks";
import { WAITING_PLACE, waitsForPlace } from "./model";

export function WaitingPlace({ className }: { className: string }): ReactNode {
  const { state } = useApp();
  const read = useLimits(rightsOf(state.workspace?.role).write);
  return waitsForPlace(read.data) ? <p role="status" className={className}>{WAITING_PLACE}</p> : null;
}
