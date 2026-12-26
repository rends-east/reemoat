import { Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http.js";
import { Icon } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { useApp } from "../context.js";
import { ABOUT_MAX, aboutSaver, type SaveState } from "../aboutSave.js";
import { SettingsCard, SettingsGroup } from "../settings/kit.js";

const SAID: Record<SaveState, ReactNode> = {
  idle: null,
  saving: "Saving…",
  saved: (
    <span className="inline-flex items-center gap-1">
      <Icon as={Check} size={12} />
      Saved
    </span>
  ),
  failed: <span className="text-danger">Couldn’t save</span>,
};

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
    <SettingsGroup title="About you" note="Shared automatically with agents you work with." action={<span role="status" className="text-xs text-muted">{SAID[state]}</span>}>
      <SettingsCard>
        <div className="p-3">
          <textarea
            {...VERBATIM_FIELD}
            rows={4}
            value={text ?? ""}
            disabled={text === null}
            aria-label="About you"
            aria-invalid={over}
            placeholder={lost ? "This did not load. Open the page again." : "For example: what you do, what you know well, how you like answers."}
            onChange={(event) => {
              setText(event.target.value);
              saver.current?.type(event.target.value);
            }}
            onBlur={() => void saver.current?.flush()}
            className="w-full resize-y rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none"
          />
          <p className={`mt-1 text-right text-2xs tabular-nums ${over ? "text-danger" : "text-faint"}`}>
            {text?.length ?? 0}/{ABOUT_MAX}
          </p>
        </div>
      </SettingsCard>
    </SettingsGroup>
  );
}
