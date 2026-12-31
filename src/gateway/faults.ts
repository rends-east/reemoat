import type { WireProtocol } from "../acp/systems.js";
import type { GatewayFault } from "./types.js";

export function faultStatus(fault: GatewayFault): number {
  return fault.retryable ? 502 : 400;
}

export function faultBody(protocol: WireProtocol, fault: GatewayFault): unknown {
  if (protocol === "anthropic-messages") {
    return { type: "error", error: { type: fault.retryable ? "api_error" : "invalid_request_error", message: fault.message } };
  }
  return {
    error: { message: fault.message, type: fault.retryable ? "server_error" : "invalid_request_error", code: fault.code },
  };
}
