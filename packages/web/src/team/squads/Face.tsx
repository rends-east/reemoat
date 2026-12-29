import { Face, Icon, type FaceSize } from "@reemoat/ui";
import { Users } from "lucide-react";
import { useContext, type ReactNode } from "react";
import { useStoredImage } from "../agents/Avatar";
import { TeamContext } from "../context";
import type { Squad } from "./types";

/** A squad's picture: its image, its emoji, else the group's mark. */
export function SquadFace({ squad, upload = null, size = 24 }: { squad?: Pick<Squad, "id" | "emoji" | "avatar"> | undefined; upload?: string | null; size?: FaceSize }): ReactNode {
  // Not `useApp`, which would redraw every face at every change of the store.
  const store = useContext(TeamContext)?.store;
  const w = store?.get().workspace?.id;
  const etag = squad?.avatar != null && "image" in squad.avatar ? squad.avatar.image : null;
  const stored = useStoredImage(store === undefined || w === undefined || squad === undefined || etag === null ? null : `${w}/${squad.id}/${etag}`, () => store!.client.squads.avatar(w!, squad!.id));
  return <Face name={null} size={size} image={upload ?? stored} emoji={squad?.emoji ?? ""} glyph={<Icon as={Users} size={size >= 24 ? 16 : 14} />} />;
}
