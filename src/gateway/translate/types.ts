import type { WireProtocol } from "../../acp/systems.js";

export interface SseEvent {
  event: string | null;
  data: string;
}

export interface TranslateContext {
  model: string;
}

export type Untranslatable = { untranslatable: string };

export interface Translator {
  inbound: WireProtocol;
  outbound: WireProtocol;
  request(body: unknown, context: TranslateContext): { body: unknown } | Untranslatable;
  whole(status: number, body: unknown, context: TranslateContext): unknown;
  stream(context: TranslateContext): { push(event: SseEvent): SseEvent[]; end(): SseEvent[] };
  error(status: number, body: unknown): unknown;
}
