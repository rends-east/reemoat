import { useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http.js";
import { Badge, Button } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import type { Me } from "../../wire.js";
import { imageUrl } from "../agents/Avatar.js";
import { useApp } from "../context.js";
import { PersonAvatar } from "../parts.js";
import { Ask, TextField, useAccountApi, useRefusal } from "./bits.js";
import { setPicture } from "./pictures.js";

const SIDE = 256;

/** The square middle of the file, at the size every face is kept. */
async function squared(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(SIDE, side);
  canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((done, failed) => canvas.toBlob((blob) => (blob === null ? failed(new Error("that picture cannot be read")) : done(blob)), "image/webp", 0.9));
}

export function Profile({ me, picture, reload, renamed }: { me: Me; picture: number | null; reload: () => void; renamed: () => void }): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const { extras } = useApp();
  const chooser = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const put = (work: () => Promise<string | null>): void => {
    setBusy(true);
    void work()
      .then(
        (url) => {
          setPicture(me.id, url);
          reload();
        },
        (cause: unknown) => {
          const words = refusal(cause);
          if (words !== null) toast("error", words);
        },
      )
      .finally(() => setBusy(false));
  };
  const chosen = (file: File | undefined): void => {
    if (file === undefined) return;
    put(async () => {
      const small = await squared(file).catch(() => {
        throw new ApiError(400, "bad_picture", "That picture cannot be read.");
      });
      await api.putPicture(small);
      return imageUrl(small);
    });
  };

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <PersonAvatar id={me.id} name={me.name} size={64} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-lg font-semibold">{me.name}</span>
            {me.isAdmin && <Badge tone="strong">admin</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => chooser.current?.click()}>{picture === null ? "Add picture" : "Change picture"}</Button>
            {picture !== null && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  put(async () => {
                    await api.removePicture();
                    return null;
                  })
                }
              >
                Remove picture
              </Button>
            )}
            <Button size="sm" onClick={() => setName(me.name)}>Change name</Button>
          </div>
        </div>
        <input
          ref={chooser}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => {
            chosen(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {name !== null && (
        <Ask
          title="Change your name"
          label="Change name"
          words={errorText}
          ready={name.trim() !== "" && name.trim() !== me.name}
          onClose={() => setName(null)}
          run={async () => {
            await api.rename(name.trim());
            setName(null);
            // The rest of the page holds the old name until it starts again.
            if (extras === null) window.location.reload();
            else renamed();
          }}
        >
          <TextField label="Name" value={name} onChange={setName} autoComplete="username" hint="You sign in with it too. At most three changes a day." autoFocus />
        </Ask>
      )}
    </>
  );
}
