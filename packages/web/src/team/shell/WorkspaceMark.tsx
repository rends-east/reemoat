import { useContext, useEffect, useState, type ReactNode } from "react";
import { Monogram } from "../../ui/bits";
import { imageUrl } from "../agents/Avatar";
import { AvatarUrls } from "../agents/avatars";
import { TeamContext } from "../context";
import type { Workspace } from "../types";

const urls = AvatarUrls.create({ create: imageUrl, revoke: (url) => URL.revokeObjectURL(url) });

/** The workspace's picture, or the letter of its name. */
export function WorkspaceMark({ workspace }: { workspace: Workspace | null }): ReactNode {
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
  if (url === null) return <Monogram name={workspace?.name ?? "?"} size="rail" className="bg-fg text-ink" />;
  return <img src={url} alt="" className="h-8 w-8 rounded-md object-cover" />;
}
