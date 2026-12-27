import { useState, type ReactNode } from "react";
import { ApiError } from "../../http.js";
import { Button, FilePick, FormGroup, FormRow, Input, Stack } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import type { Me } from "../../wire.js";
import { imageUrl } from "../agents/Avatar.js";
import { PersonAvatar } from "../parts.js";
import { SettingsGroup, type Autosave } from "../settings/kit.js";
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
  const chosen = (file: File): void => {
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
      <Stack gap="m">
        <Stack gap="2xs">
          <FormGroup note="Press the picture to upload another. Your name is what you sign in with too; it can change three times a day.">
            <FormRow label="Avatar">
              {picture !== null && (
                <Button
                  size="sm"
                  kind="quiet"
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
              <FilePick label="Upload a picture" accept="image/png,image/jpeg,image/webp" disabled={busy} onPick={chosen}>
                <PersonAvatar id={me.id} name={me.name} size={48} />
              </FilePick>
            </FormRow>
            <FormRow
              label="Name"
              field={
                <Input
                  bare
                  label="Name"
                  value={name.value}
                  maxLength={64}
                  autoComplete="username"
                  verbatim
                  onChange={name.change}
                  onBlur={name.flush}
                  onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && name.flush()}
                />
              }
            />
          </FormGroup>
        </Stack>
        {email}
      </Stack>
    </SettingsGroup>
  );
}
