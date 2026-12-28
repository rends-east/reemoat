import { Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http.js";
import { FormGroup, FormRow, Icon, Inline, Reserve, Text, TextArea } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import { useApp } from "../context.js";
import { ABOUT_MAX, aboutSaver, type SaveState } from "../aboutSave.js";
import { SettingsGroup } from "../settings/kit.js";

const SAID: Record<SaveState, ReactNode> = {
  idle: null,
  saving: "Saving…",
  saved: (
    <Inline gap="2xs">
      <Icon as={Check} size={14} />
      Saved
    </Inline>
  ),
  failed: <Text role="small" tone="danger">Couldn’t save</Text>,
};

/** The count is said only near the end. */
const COUNT_FROM = 1800;

const WIDEST = [<Text role="small">{SAID.saving}</Text>, <Text role="small">{SAID.saved}</Text>];

export function AboutYou(): ReactNode {
  const { store } = useApp();
  const [text, setText] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const [lost, setLost] = useState(false);
  const saver = useRef<ReturnType<typeof aboutSaver> | null>(null);

  useEffect(() => {
    let gone = false;
    store.client.aboutMe().then(
      (held) => {
        if (gone) return;
        saver.current = aboutSaver(held, (next) => store.client.setAboutMe(next), setState, (cause) => toast("error", errorText(cause)));
        setText(held);
      },
      () => !gone && setLost(true),
    );
    return () => {
      gone = true;
      void saver.current?.flush();
    };
  }, [store]);

  const over = (text?.length ?? 0) > ABOUT_MAX;
  return (
    <SettingsGroup title="About you" note="Shared automatically with agents you work with." action={
      <Inline gap="s">
        {(text?.length ?? 0) >= COUNT_FROM && <Text role="small" tone={over ? "danger" : "muted"}>{`${text?.length ?? 0} / ${ABOUT_MAX}`}</Text>}
        <Reserve widest={WIDEST}><span role="status"><Text role="small" tone="muted">{SAID[state]}</Text></span></Reserve>
      </Inline>
    }>
      <FormGroup>
        <FormRow
          label={
            <TextArea
              bare
              label="About you"
              rows={4}
              maxLength={ABOUT_MAX}
              value={text ?? ""}
              disabled={text === null}
              invalid={over}
              verbatim
              placeholder={lost ? "This did not load. Open the page again." : "What you do, what you know well, how you like answers."}
              onChange={(next) => {
                setText(next);
                saver.current?.type(next);
              }}
              onBlur={() => void saver.current?.flush()}
            />
          }
        />
      </FormGroup>
    </SettingsGroup>
  );
}
