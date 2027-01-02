import { AlarmClock, BookOpen, Bug, ChartLine, Check, CircleSlash, GitPullRequest, Hand, ListTodo, LoaderCircle, Newspaper, ShieldCheck, Webhook, X, type LucideIcon } from "lucide-react";
import type { Template } from "./templates";
import type { Firing, ListedAutopilot } from "./types";

export const TEMPLATE_MARK: Record<Template["mark"], LucideIcon> = { news: Newspaper, pulls: GitPullRequest, bug: Bug, report: ChartLine, shield: ShieldCheck, book: BookOpen };

export const triggerMark = (one: Pick<ListedAutopilot, "triggerKinds">): LucideIcon => (one.triggerKinds.includes("schedule") ? AlarmClock : one.triggerKinds.includes("webhook") ? Webhook : Hand);

export const FIRING_MARK: Record<Firing["status"], LucideIcon> = { task_created: ListTodo, running: LoaderCircle, completed: Check, failed: X, skipped: CircleSlash };
