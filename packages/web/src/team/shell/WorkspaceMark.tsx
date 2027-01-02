import { useContext, useEffect, useState, type ReactNode } from "react";
import { Face } from "@reemoat/ui";
import { Monogram } from "../../ui/bits";
import { imageUrl } from "../agents/Avatar";
import { AvatarUrls } from "../agents/avatars";
import { TeamContext } from "../context";
import type { Workspace } from "../types";

const urls = AvatarUrls.create({ create: imageUrl, revoke: (url) => URL.revokeObjectURL(url) });

export function WorkspaceMark({ workspace, size = "rail" }: { workspace: Workspace | null; size?: "rail" | "small" | "line" }): ReactNode {
  const store = useContext(TeamContext)?.store;
  const id = workspace?.id;
  const etag = workspace?.avatar?.image ?? null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (store === undefined || id === undefined || etag === null) return;
    let live = true;
    const taken = urls.take(`${id}/${etag}`, () => store.client.workspacePicture(id));
    void taken.url.then((next) => live && setUrl(next));
    return () => {
      live = false;
      taken.release();
    };
  }, [store, id, etag]);
  const line = size === "line";
  const small = size === "small";
  if (small) return <Face name={workspace?.name ?? "?"} kind="workspace" size={24} image={url} />;
  if (url === null) return <Monogram name={workspace?.name ?? "?"} size="rail" className={`bg-brand text-on-brand ${line ? "h-5! w-5! rounded-sm! text-2xs!" : ""}`} />;
  return <img src={url} alt="" className={`shrink-0 object-cover ${line ? "h-5 w-5 rounded-sm" : "h-8 w-8 rounded-md"}`} />;
}
