export type Reach = "unknown" | "probing" | "online" | "offline";

export type OfflineReason =
  | "no_route"
  | "no_token"
  | "not_enrolled"
  | "cp_unreachable"
  | "over_limit"
  | "owner_disabled"
  | "no_machine_key"
  | "no_device_key"
  | "machine_key_changed"
  | "device_pending"
  | null;
