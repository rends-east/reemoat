export interface Daily {
  time: string;
  timezone: string;
}

export interface Checkin {
  enabled: boolean;
  seconds: number;
  daily: Daily | null;
  instructions: string;
  /** Null until it is first turned on, or the lead first writes. */
  chatId: string | null;
  state: "off" | "on" | "paused";
  pauseReason: string | null;
  nextAt: number | null;
  lastAt: number | null;
  lastOutcome: string | null;
  lastNote: string | null;
}

export interface CheckinView {
  checkin: Checkin;
  status: "idle" | "running" | "reported" | "silent" | "failed" | "offline" | "timeout" | "cancelled";
  summary?: string;
}

export type CheckinPatch = Partial<Pick<Checkin, "enabled" | "seconds" | "daily">>;
