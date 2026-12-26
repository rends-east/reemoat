export type Reach = "unknown" | "probing" | "online" | "offline";

export type OfflineReason =
  | "no_route"
  | "no_token"
  | "not_enrolled"
  | "cp_unreachable"
  | "over_limit"
  | "owner_disabled"
  // The daemon never announced its static key: refuse rather than fall back to plaintext.
  | "no_machine_key"
  // The Authority still refuses this installation's device key after mint's one re-registration attempt.
  | "no_device_key"
  // The server names a key this device did not pin for the machine, and the pinned one no longer answers (Q1.657).
  | "machine_key_changed"
  // The machine lets in only keys its owner approved, and this device's is waiting there (Q1.655).
  | "device_pending"
  | null;
