import { useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http.js";
import { Button, FIELD } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import type { Me } from "../../wire.js";
import { imageUrl } from "../agents/Avatar.js";
import { PersonAvatar } from "../parts.js";
import { SettingRow, SettingsCard, SettingsGroup, type Autosave } from "../settings/kit.js";
import { useAccountApi, useRefusal } from "./bits.js";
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

export function Profile({ me, picture, name, reload, email }: { me: Me; picture: number | null; name: Autosave; reload: () => void; email: ReactNode }): ReactNode {
  const api = useAccountApi();
  const refusal = useRefusal();
  const chooser = useRef<HTMLInputElement>(null);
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
    <SettingsGroup>
      <SettingsCard>
        <SettingRow label="Avatar" note="Press the picture to upload another.">
          {picture !== null && (
            <Button
              size="sm"
              tone="ghost"
              disabled={busy}
              onClick={() =>
                put(async () => {
                  await api.removePicture();
                  return null;
                })
              }
            >
              Remove
            </Button>
          )}
          <button type="button" disabled={busy} onClick={() => chooser.current?.click()} aria-label="Upload a picture" title="Upload a picture" className="tap press flex rounded-full disabled:opacity-60">
            <PersonAvatar id={me.id} name={me.name} size={48} />
          </button>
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
        </SettingRow>
        <SettingRow label="Name" note="You sign in with it too. At most three changes a day." htmlFor="profile-name" stacked>
          <input
            id="profile-name"
            value={name.value}
            maxLength={64}
            autoComplete="username"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(event) => name.change(event.target.value)}
            onBlur={name.flush}
            onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && name.flush()}
            className={`w-full ${FIELD}`}
          />
        </SettingRow>
        {email}
      </SettingsCard>
    </SettingsGroup>
  );
}
