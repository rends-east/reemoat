import { Text } from "@reemoat/ui";
import type { ReactNode } from "react";
import { ApiError } from "../../http";
import { useApp } from "../context";
import { href } from "../route";

export interface Owned {
  id: string;
  name: string;
}

/** The workspaces that would be left without an owner, as a refusal to delete names them; null for any other failure. */
export function ownedOf(cause: unknown): Owned[] | null {
  if (!ApiError.isApiError(cause) || cause.code !== "sole_owner") return null;
  return (cause.detail as { workspaces?: Owned[] } | null)?.workspaces ?? [];
}

export function SoleOwner({ workspaces, onClose }: { workspaces: Owned[]; onClose: () => void }): ReactNode {
  const { state } = useApp();
  if (workspaces.length === 0) return null;
  return (
    <ul>
      {workspaces.map((one) => {
        const slug = state.workspaces.find((held) => held.id === one.id)?.slug;
        return (
          <li key={one.id} className="wrap-anywhere">
            <Text>{slug === undefined ? one.name : <a href={`${href.workspace(slug)}/team`} onClick={onClose} className="tap underline underline-offset-2">{one.name}: members</a>}</Text>
          </li>
        );
      })}
    </ul>
  );
}
