import { useState, type ReactNode } from "react";
import { AlarmClock, Check, Plus, RotateCcw, ScrollText } from "lucide-react";
import { AddLine, AnswerDone, AnswerRows, AskedBody, AskedCard, AskedFoot, AskedNote, AskedTabs, AskedText, Dot, EventLine, Face, FootLine, IconButton, ReplyRest, ReplyRow, Line, LineCaption, LineNote, Lines, LivePill, MoreMenu, PillLine, Post, PostCard, SeekPill, SideNote, SideRow, SideSection, SideSections, Text, Valued } from "@reemoat/ui";

export const title = "Task page";

const more = <MoreMenu label="Actions" items={[{ kind: "act", label: "Copy link", onPick: () => {} }]} />;

export default function TaskFamily(): ReactNode {
  const [open, setOpen] = useState(true);
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <LivePill face={<Face name="Builder" size={16} />} words="Builder is working" time="4m 2s" onPress={() => {}} />
      <SideSections>
        <div>
          <Valued mark={<AlarmClock size={14} />}>Its words begin at one x</Valued>
          <Valued>One without a mark</Valued>
          <AddLine label="Add" onPress={() => {}} />
        </div>
        <SideSection title="Wake-ups" open={open} onToggle={() => setOpen(!open)} act={<IconButton icon={Plus} label="Add" onClick={() => {}} />}>
          <SideRow mark={<AlarmClock size={14} />} title="Every 4 hours" line="Next: today 17:09" more={more} onPress={() => {}} />
          <SideRow mark={<Dot tone="live" />} title="A very long name that does not fit in a column of this width" line="Paused: it reached its limit" tone="danger" end="4m" onPress={() => {}} />
          <SideNote onPress={() => {}}>Show 3 more</SideNote>
        </SideSection>
        <SideNote>Created by Rin · Dec 26</SideNote>
      </SideSections>
      <Lines label="Subtasks">
        <LineCaption>Stage 1</LineCaption>
        <Line lead={<Check size={14} />} meta="RMT-4" title="A finished one" muted more={more} end={<Face name="Builder" size={16} />} onPress={() => {}} />
        <Line lead={<Face name="Builder" size={20} />} title="A run, 44 high" tall end={<><IconButton icon={ScrollText} label="Full log" onClick={() => {}} /><IconButton icon={RotateCcw} label="Retry" onClick={() => {}} /></>} onPress={() => {}} />
        <LineNote>Waiting for the folder.</LineNote>
      </Lines>
      <EventLine mark={<Face name="Rin" size={16} />} at="3d ago">Rin created the task</EventLine>
      <PostCard>
        <FootLine expanded={false} lead={<Check size={14} />} words="2 resolved comments from Mira, Rin" onPress={() => {}} />
      </PostCard>
      <PostCard>
        <Post face={<Face name="Mira" size={20} />} head={<Text role="small" weight={600}>Mira</Text>} acts={more}>
          <Text>Please also cover a restart while a permission is pending.</Text>
        </Post>
        <ReplyRow face={<Face name="Rin" size={20} />} field={<ReplyRest words="Leave a reply…" onFocus={() => {}} />} onPress={() => {}} />
      </PostCard>
      <PostCard>
        <ReplyRow filled face={<Face name="Rin" size={20} />} field={<Text role="body">Words that are in it.</Text>} acts={<IconButton icon={Plus} label="Attach" size="compact" />} below={<Text role="caption" tone="muted">What a press of Send will start.</Text>} onPress={() => {}} />
      </PostCard>
      <AskedCard id="one" label="Question">
        <AskedTabs label="Questions" items={[{ id: "a", title: "Which way should it go?", answered: true }, { id: "b", title: "Which checks should run?", answered: false }]} at={0} onGo={() => {}} dismiss={{ label: "Dismiss all", onPress: () => {} }} />
        <AskedBody head={<AskedText><Text weight={600}>Which way should it go?</Text></AskedText>}>
          <AnswerRows label="Choose one" multiple={false} rows={[{ id: "a", label: "A divider", word: "Recommended", description: "One line between the two." }, { id: "b", label: "A badge" }]} chosen={["a"]} onPress={() => {}} other={{ label: "Other", on: false, onPress: () => {}, field: null }} />
        </AskedBody>
        <AskedNote>
          <Text tone="faint">Add a note</Text>
        </AskedNote>
        <AskedFoot back={() => {}} main={{ label: "Skip", quiet: true, onPress: () => {} }} />
      </AskedCard>
      <AnswerDone id="two" label="Question" rows={[{ id: "a", title: "Which checks should run?", chosen: "typecheck, webcheck" }]} said="Mira answered · 3h ago" open={open} onToggle={() => setOpen(!open)}>
        <AnswerRows label="Choose several" multiple rows={[{ id: "a", label: "typecheck" }, { id: "b", label: "webcheck" }]} chosen={["a"]} />
      </AnswerDone>
      <div className="relative pt-16">
        <PillLine>
          <SeekPill label="Question" up onPress={() => {}} />
        </PillLine>
      </div>
    </div>
  );
}
