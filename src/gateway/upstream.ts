import type { UpstreamTransport } from "./types.js";

export const REAL_UPSTREAM: UpstreamTransport = {
  async send(request) {
    const response = await fetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      signal: request.signal,
      redirect: "error",
    });
    return {
      status: response.status,
      header: (name) => response.headers.get(name),
      body: response.body,
    };
  },
};
