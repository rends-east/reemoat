import { ChevronRight, ListTodo, MessageSquare, Sparkles } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { Icon } from "../../../ui/bits";
import { SettingsCard } from "../../settings/kit";

type Glyph = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

export function StepDone({ face, words, offline, onTask, onChat, onSkills }: { face: ReactNode; words: string; offline: boolean; onTask: (() => void) | null; onChat: (() => void) | null; onSkills: () => void }): ReactNode {
  return (
    <>
      <div className="mb-8 flex items-center gap-4">
        {face}
        <div className="min-w-0">
          <p className="text-sm wrap-anywhere">{words}</p>
          {offline && <p className="mt-0.5 text-xs text-muted">It starts when the machine is back.</p>}
        </div>
      </div>
      <SettingsCard>
        {onTask !== null && <Next icon={ListTodo} label="Give it a task" note="Write what it should do and it starts." onClick={onTask} />}
        {onChat !== null && <Next icon={MessageSquare} label="Chat with it" note="Ask it something and watch it work." onClick={onChat} />}
        <Next icon={Sparkles} label="Add skills" note="Teach it how your team does things." onClick={onSkills} />
      </SettingsCard>
    </>
  );
}

function Next({ icon, label, note, onClick }: { icon: Glyph; label: string; note: string; onClick: () => void }): ReactNode {
  return (
    <button type="button" onClick={onClick} className="tap flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-raised first:rounded-t-lg last:rounded-b-lg">
      <Icon as={icon} size={18} className="text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{note}</span>
      </span>
      <Icon as={ChevronRight} size={15} className="text-faint" />
    </button>
  );
}
