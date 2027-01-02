import { Pencil } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { SIGN_FLUSH } from "./Button.js";
import { GrowArea, type GrowAreaProps } from "./Grow.js";
import { IconButton } from "./IconButton.js";
import { Text } from "./Text.js";

export function TitleField({ value, onChange, onEnter, rename = "Rename", fixed = false, ...rest }: Omit<GrowAreaProps, "look" | "flush" | "ref" | "onChange" | "onKeyDown" | "onFocus" | "onBlur" | "value"> & { value: string; onChange: (next: string) => void; onEnter?: () => void; rename?: string; fixed?: boolean }): ReactNode {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [writing, setWriting] = useState(false);
  const again = (): void => {
    const at = field.current;
    at?.focus();
    at?.setSelectionRange(at.value.length, at.value.length);
  };
  if (fixed) {
    return (
      <div data-title-field="" className="wrap-anywhere">
        <div className="py-1">
          <Text role="display" as="h2">{value}</Text>
        </div>
      </div>
    );
  }
  return (
    <div data-title-field="" className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">
        <GrowArea
          {...rest}
          ref={field}
          flush
          look="title"
          value={value}
          onChange={(event) => onChange(event.target.value.replaceAll("\n", " "))}
          onFocus={() => setWriting(true)}
          onBlur={() => setWriting(false)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            onEnter?.();
          }}
        />
      </div>
      <span className={`flex h-7 shrink-0 items-center ${SIGN_FLUSH} ${writing || value === "" ? "invisible" : ""}`}>
        <IconButton icon={Pencil} label={rename} onClick={again} />
      </span>
    </div>
  );
}
