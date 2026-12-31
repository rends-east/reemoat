import { GrowArea, Skeleton } from "@reemoat/ui";
import { lazy, Suspense, useLayoutEffect, useRef, type MutableRefObject, type ReactNode } from "react";
import { VERBATIM_FIELD } from "../../ui/composing";
import type { EditorProps } from "./types";

export type { EditorHandle, EditorProps, Marked, Passage } from "./types";

const Loaded = lazy(() => import("./Editor"));

function Waiting({ focused, ...props }: EditorProps & { focused: MutableRefObject<boolean> }): ReactNode {
  const area = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => () => void (focused.current = document.activeElement === area.current), [focused]);
  return (
    <GrowArea
      {...VERBATIM_FIELD}
      ref={area}
      autoFocus={props.autoFocus}
      value={props.value}
      readOnly={props.readOnly === true || props.held === true || props.onChange === undefined}
      aria-label={props.label ?? "Text"}
      placeholder={props.placeholder}
      onChange={(event) => props.onChange?.(event.target.value)}
      onKeyDown={(event) => {
        if (!event.nativeEvent.isComposing && props.onKeys?.(event.nativeEvent) === true) event.preventDefault();
      }}
    />
  );
}

export function TextEditor(props: EditorProps): ReactNode {
  const focused = useRef(false);
  return (
    <Suspense fallback={props.box === true ? <Waiting {...props} focused={focused} /> : <Skeleton rows={6} />}>
      <Loaded {...props} focused={focused} />
    </Suspense>
  );
}
