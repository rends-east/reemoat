import type { MachineCatalogue, SystemId, WireProtocol } from "../acp/systems.js";

export type GatewayFaultCode =
  | "gateway_no_credential"
  | "gateway_signed_out"
  | "gateway_provider_gone"
  | "gateway_wrong_model"
  | "gateway_untranslatable"
  | "gateway_upstream_refused"
  | "gateway_usage_limit"
  | "gateway_upstream_unreachable";

export interface GatewayFault {
  code: GatewayFaultCode;
  message: string;
  retryable: boolean;
}

export interface GrantSpec {
  system: SystemId;
  model: string | null;
  inbound: WireProtocol;
  outbound: { protocol: WireProtocol; baseUrl: string };
  onFault?(fault: GatewayFault): void;
}

export interface GatewayGrant {
  origin: string;
  bearer: string;
  close(): void;
}

export interface GatewayGrants {
  open(spec: GrantSpec): GatewayGrant;
}

export interface UpstreamRequest {
  url: string;
  headers: Record<string, string>;
  body: Buffer;
  signal: AbortSignal;
}

export interface UpstreamResponse {
  status: number;
  header(name: string): string | null;
  body: ReadableStream<Uint8Array> | null;
}

export interface UpstreamTransport {
  send(request: UpstreamRequest): Promise<UpstreamResponse>;
}

export interface GatewayDeps {
  secretFor(system: SystemId, signal: AbortSignal): Promise<string | GatewayFault>;
  machine(): MachineCatalogue;
  transport: UpstreamTransport;
}
