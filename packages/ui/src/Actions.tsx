import { Children, isValidElement, type ReactNode } from "react";
import { Button } from "./Button.js";
import { IconButton } from "./IconButton.js";
import { MoreMenu } from "./MoreMenu.js";

const IN_DEV = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true;

/** The acts of a header or a foot, at most two buttons (the main one and one more, a quiet one) and one `…`; a third goes into the menu, and development says so. */
export function Actions({ children }: { children: ReactNode }): ReactNode {
  if (IN_DEV) {
    const kinds = Children.toArray(children).filter(isValidElement).map((one) => one.type);
    const buttons = kinds.filter((type) => type === Button || type === IconButton).length;
    const menus = kinds.filter((type) => type === MoreMenu).length;
    if (buttons > 2 || menus > 1) console.error(`A line of acts has ${buttons} buttons and ${menus} menus; two buttons and one menu at most, the rest goes into the menu`);
  }
  return <div className="flex min-w-0 items-center gap-2">{children}</div>;
}
