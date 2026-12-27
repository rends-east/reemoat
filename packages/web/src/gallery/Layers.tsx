import { useRef, useState, type ReactNode } from "react";
import { Trash2, Pencil } from "lucide-react";
import { ActionMenu, Button, Confirm, Dialog, DialogBody, DialogFoot, DialogHead, Field, Input, Inline, MoreMenu, Popover, Stack, Text, toast, Tooltip, IconButton, ToastHost } from "@reemoat/ui";

export const title = "Layers";

export default function Layers(): ReactNode {
  const [menu, setMenu] = useState(false);
  const [pop, setPop] = useState(false);
  const [rows, setRows] = useState(false);
  const rowsAnchor = useRef<HTMLButtonElement | null>(null);
  const [dialog, setDialog] = useState<null | "sm" | "md" | "lg">(null);
  const [confirm, setConfirm] = useState<null | "plain" | "danger">(null);
  const menuAnchor = useRef<HTMLButtonElement | null>(null);
  const popAnchor = useRef<HTMLButtonElement | null>(null);
  const [name, setName] = useState("");
  return (
    <Stack gap="s">
      <ToastHost />
      <Inline gap="xs" wrap controls="md">
        <Button ref={menuAnchor} expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)}>ActionMenu</Button>
        <Button ref={popAnchor} expanded={pop} haspopup="dialog" onClick={() => setPop(!pop)}>Popover, content</Button>
        <Button ref={rowsAnchor} expanded={rows} haspopup="dialog" onClick={() => setRows(!rows)}>Popover, rows</Button>
        <MoreMenu label="More" items={[{ kind: "act", label: "Rename", icon: Pencil, onPick: () => toast("ok", "Renamed") }, { kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => {} }]} />
        <Tooltip label="Delete the thing"><IconButton icon={Trash2} label="Delete" kind="danger" /></Tooltip>
        <Button onClick={() => setDialog("sm")}>Dialog 400</Button>
        <Button onClick={() => setDialog("md")}>Dialog 560</Button>
        <Button onClick={() => setDialog("lg")}>Dialog 720</Button>
        <Button onClick={() => setConfirm("plain")}>Confirm</Button>
        <Button kind="danger" onClick={() => setConfirm("danger")}>Confirm, destroying</Button>
        <Button onClick={() => toast("ok", "Saved.")}>Toast</Button>
        <Button onClick={() => toast("ok", `Task moved to Done (${Math.round(performance.now())}).`, { label: "Undo", href: "#undo" })}>Toast, with action</Button>
        <Button onClick={() => toast("error", "Could not reach the machine. Check that it is on and try again in a minute.")}>Toast, failed</Button>
      </Inline>
      {menu && (
        <ActionMenu anchor={menuAnchor} label="Actions" onClose={() => setMenu(false)} items={[
          { kind: "act", label: "Rename", icon: Pencil, onPick: () => {} },
          { kind: "pick", label: "Pinned", checked: true, onPick: () => {} },
          { kind: "heading", label: "Move" },
          { kind: "act", label: "To the top", onPick: () => {} },
          { kind: "act", label: "To the bottom", onPick: () => {} },
          { kind: "heading", label: "Share" },
          { kind: "act", label: "Copy link", onPick: () => {} },
          { kind: "sub", label: "Move to", items: [{ kind: "act", label: "Inbox", onPick: () => {} }, { kind: "act", label: "Archive", onPick: () => {} }] },
          { kind: "line" },
          { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => {} },
        ]} />
      )}
      {pop && (
        <Popover anchor={popAnchor} label="Rename" onClose={() => setPop(false)}>
          <Stack gap="xs"><Field label="New name"><Input value={name} onChange={setName} autoFocus /></Field><Text role="small" tone="muted">Press Escape to leave.</Text></Stack>
        </Popover>
      )}
      {rows && (
        <Popover anchor={rowsAnchor} label="Move to" holds="rows" onClose={() => setRows(false)}>
          <Stack gap="2xs">{["Inbox", "Archive", "Someday"].map((one) => <Button key={one} kind="quiet" onClick={() => setRows(false)}>{one}</Button>)}</Stack>
        </Popover>
      )}
      {dialog !== null && (
        <Dialog title="New thing" width={dialog} onClose={() => setDialog(null)} onSubmit={() => setDialog(null)}>
          <DialogHead />
          <DialogBody>
            <Field label="Name"><Input value={name} onChange={setName} /></Field>
            <Text role="small" tone="muted">A dialog is for something that is written and sent.</Text>
          </DialogBody>
          <DialogFoot>
            <Button kind="quiet" onClick={() => setDialog(null)}>Cancel</Button>
            <Button kind="primary" type="submit">Create</Button>
          </DialogFoot>
        </Dialog>
      )}
      {confirm !== null && (
        <Confirm title={confirm === "danger" ? "Delete this task?" : "Archive this task?"} confirm={confirm === "danger" ? "Delete" : "Archive"} danger={confirm === "danger"} onConfirm={() => setConfirm(null)} onClose={() => setConfirm(null)}>
          <Text tone="muted">It leaves the board and its comments with it.</Text>
        </Confirm>
      )}
    </Stack>
  );
}
