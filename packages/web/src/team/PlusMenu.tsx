import { IconButton } from "@reemoat/ui";
import { Plus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ActionMenu, type MenuItem } from "../ui/kit/ActionMenu";

export function PlusMenu({ label, size, items }: { label: string; size?: "compact"; items: MenuItem[] }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton ref={button} icon={Plus} label={label} {...(size !== undefined && { size })} expanded={open} haspopup="menu" onClick={() => setOpen(!open)} />
      {open && <ActionMenu anchor={button} label={label} items={items} onClose={() => setOpen(false)} />}
    </>
  );
}
