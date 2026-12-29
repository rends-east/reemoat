import { useState, type ReactNode } from "react";
import { Archive, Clock, Folder, Inbox, Settings, Users } from "lucide-react";
import { Choices, Dot, Face, Grow, IconButton, Inline, MoreMenu, Panel, PanelDetail, PanelNote, PanelRow, PanelSearch, PanelSection, Segments, UnreadCount } from "@reemoat/ui";

export const title = "Panel";

export default function PanelFamily(): ReactNode {
  const [tab, setTab] = useState("Inbox");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(true);
  const [box, setBox] = useState("inbox");
  return (
    <div className="w-64 rounded-sheet bg-surface">
      <Panel title="Panel">
        <PanelSearch value={query} label="Search" placeholder="Search" clearLabel="Clear" onChange={setQuery} />
        <div className="px-2"><Segments fill label="Tabs" items={["Inbox", "Snoozed", "Archive"].map((one) => ({ value: one, label: one }))} value={tab} onChange={setTab} /></div>
        <PanelSection title="Section" count={3}>
          <PanelRow icon={Inbox} label="Rest" to="#panel" />
          <PanelRow icon={Users} label="Chosen" active to="#panel" count={4} />
          <PanelRow icon={Settings} label="A very long name that does not fit in a column of this width" note="note" to="#panel" />
          <PanelRow mark={<Dot />} label="A row of three lines that says a lot about what happened here, and keeps saying it" note="2m" detail={<PanelDetail tone="muted">Small second line</PanelDetail>} onPress={() => {}} />
          <PanelRow mark={<Dot />} label="Detail lines use the whole width of the row" note="9m" detail={<><PanelDetail>Second line, as wide as the row can be made</PanelDetail><PanelDetail tone="faint">Third line, quieter</PanelDetail></>} onPress={() => {}} />
          <PanelRow slim face={<Face name="Rin" size={20} />} label="A slim row: a face of 20 on the glyphs' column" note="3m" detail={<PanelDetail>Its second line begins at the same x</PanelDetail>} mark={<Dot />} onPress={() => {}} />
          <PanelRow icon={Folder} label="With a plus on hover" count={2} add={{ label: "New", onPress: () => {} }} onPress={() => {}} />
          <PanelRow mark={<UnreadCount>3</UnreadCount>} label="A count at the end" onPress={() => {}} />
        </PanelSection>
        <PanelSection label="Choices" lead={<Inline gap="2xs" controls="sm"><Choices label="Boxes" items={[{ value: "inbox", label: "Inbox", icon: Inbox }, { value: "snoozed", label: "Snoozed", icon: Clock }, { value: "archive", label: "Archive", icon: Archive }]} value={box} onChange={setBox} /><Grow /><MoreMenu label="Actions" items={[{ kind: "act", label: "Mark all read", onPick: () => {} }]} /></Inline>}>
          <PanelNote row>Nothing here.</PanelNote>
        </PanelSection>
        <PanelSection title="Toggles" count={4} action={<><IconButton icon={Clock} label="Snoozed" active onClick={() => {}} /><IconButton icon={Archive} label="Archive" active={false} onClick={() => {}} /></>} more={<MoreMenu label="Actions" items={[{ kind: "act", label: "Mark all read", onPick: () => {} }]} />}>
          <PanelRow slim face={<Face name="Rin" size={16} />} label="One line, the act in the dot's place on hover" mark={<Dot />} act={{ icon: Archive, label: "Archive", onPress: () => {}, touch: false }} onPress={() => {}} />
          <PanelRow faint label="Show 5 more" onPress={() => {}} />
        </PanelSection>
        <PanelSection title="Tree">
          <PanelRow expanded={open} open={open} label="Folder" onPress={() => setOpen(!open)} />
          {open && <PanelRow icon={Folder} indent={1} label="Inside" to="#panel" />}
        </PanelSection>
        <PanelSection title="Empty">
          <PanelNote>Nothing here.</PanelNote>
        </PanelSection>
      </Panel>
    </div>
  );
}
