import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface TokenCounts {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  requests: number;
}

export interface TokenRequest {
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  httpMs: number;
}

export interface TokenUsageSnapshot {
  session: TokenCounts;
  cumulative: TokenCounts;
  lastRequest: (TokenRequest & { time: string }) | null;
}

const zero = (): TokenCounts => ({ promptTokens: 0, completionTokens: 0, totalTokens: 0, requests: 0 });

export class TokenUsageStore {
  private session = zero();
  private cumulative = zero();
  private lastRequest: TokenUsageSnapshot["lastRequest"] = null;

  constructor(private readonly path: string) {
    if (!existsSync(path)) return;
    try {
      const payload = JSON.parse(readFileSync(path, "utf8")) as Partial<TokenUsageSnapshot>;
      this.cumulative = { ...zero(), ...payload.cumulative };
      this.lastRequest = payload.lastRequest ?? null;
    } catch {
      this.cumulative = zero();
    }
  }

  add(request: TokenRequest): TokenUsageSnapshot {
    this.session = this.addCounts(this.session, request);
    this.cumulative = this.addCounts(this.cumulative, request);
    this.lastRequest = { ...request, time: new Date().toISOString() };
    const snapshot = this.snapshot();
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    return snapshot;
  }

  snapshot(): TokenUsageSnapshot {
    return {
      session: { ...this.session },
      cumulative: { ...this.cumulative },
      lastRequest: this.lastRequest ? { ...this.lastRequest } : null,
    };
  }

  private addCounts(current: TokenCounts, request: TokenRequest): TokenCounts {
    return {
      promptTokens: current.promptTokens + Math.max(0, request.promptTokens || 0),
      completionTokens: current.completionTokens + Math.max(0, request.completionTokens || 0),
      totalTokens: current.totalTokens + Math.max(0, request.totalTokens || 0),
      requests: current.requests + 1,
    };
  }
}
