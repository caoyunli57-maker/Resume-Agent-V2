import type { ServerHealth } from "./types.js";

export function normalizeServerUrl(value: string): string {
  const trimmed = value.trim().replace(/\/$/, "");
  const parsed = new URL(trimmed);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error("Server address must use http or https.");
  }
  return trimmed;
}

export async function checkServerHealth(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5_000,
): Promise<ServerHealth> {
  const startedAt = Date.now();
  try {
    const url = normalizeServerUrl(serverUrl);
    const response = await fetchImpl(`${url}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return {
        ready: false,
        status: "offline",
        latencyMs: Date.now() - startedAt,
        error: `HTTP ${response.status}`,
      };
    }
    const payload = (await response.json()) as Record<string, unknown>;
    return {
      ready: payload.status === "ok",
      status: String(payload.status ?? "unknown"),
      version: typeof payload.version === "string" ? payload.version : undefined,
      model: typeof payload.model === "string" ? payload.model : undefined,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      ready: false,
      status: "offline",
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "Server unavailable",
    };
  }
}
