import type { ReactNode } from "react";
import { Button } from "./Button.js";
import { Dialog, DialogBody, DialogFoot, DialogHead } from "./Dialog.js";

/** One question with two answers; what it will do is in the button, and a destroying one is red. */
export function Confirm({
  title,
  confirm,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirm: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}): ReactNode {
  return (
    <Dialog title={title} width="sm" onClose={onClose}>
      <DialogHead />
      {children !== undefined && <DialogBody>{children}</DialogBody>}
      <DialogFoot>
        <Button kind="quiet" autoFocus={danger} onClick={onClose}>
          Cancel
        </Button>
        <Button kind={danger ? "danger" : "primary"} solid={danger} autoFocus={!danger} busy={busy} onClick={onConfirm}>
          {confirm}
        </Button>
      </DialogFoot>
    </Dialog>
  );
}
