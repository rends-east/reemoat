import { Camera } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http.js";
import { Button, FilePick, FormGroup, FormRow, Input, Stack } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import type { Me } from "../../wire.js";
import { imageUrl } from "../agents/Avatar.js";
import { PersonAvatar } from "../parts.js";
import { SettingsGroup } from "../settings/kit.js";
import { useAccountApi, useRefusal } from "./bits.js";
import { squared } from "../squared.js";
import { setPicture } from "./pictures.js";

/** What the Name row holds: what is typed until it is taken, and why it was not. */
export interface NameField {
  value: string;
  error: string | null;
  change(next: string): void;
  send(): void;
}

export function Profile({ me, picture, name, reload, email }: { me: Me; picture: number | null; name: NameField; reload: () => void; email: ReactNode }): ReactNode {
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
        <FormGroup>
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
            <FilePick label="Change avatar" accept="image/png,image/jpeg,image/webp" disabled={busy} onPick={chosen} shade={Camera}>
              <PersonAvatar id={me.id} name={me.name} size={48} />
            </FilePick>
          </FormRow>
          <FormRow
            label="Name"
            {...(name.error !== null && { error: name.error })}
            field={
              <Input
                bare
                label="Name"
                value={name.value}
                maxLength={64}
                autoComplete="username"
                verbatim
                invalid={name.error !== null}
                onChange={name.change}
                onBlur={name.send}
                onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && name.send()}
              />
            }
          />
        </FormGroup>
        {email}
      </Stack>
    </SettingsGroup>
  );
}
