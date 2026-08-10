import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DesktopConfig } from "./types.js";
import { normalizeServerUrl } from "./server-health.js";

export const DEFAULT_CONFIG: DesktopConfig = {
  serverUrl: process.env.AGENT_SERVER_URL ?? "http://localhost:8001",
  clientPath: process.env.RESUME_AGENT_CLIENT_PATH ?? "",
  chromePath: "auto",
};

export class ConfigStore {
  constructor(private readonly path: string) {}

  load(): DesktopConfig {
    if (!existsSync(this.path)) return { ...DEFAULT_CONFIG };
    try {
      const payload = JSON.parse(readFileSync(this.path, "utf-8")) as Partial<DesktopConfig>;
      return this.validate({ ...DEFAULT_CONFIG, ...payload });
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  save(config: DesktopConfig): DesktopConfig {
    const validated = this.validate(config);
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(validated, null, 2)}\n`, "utf-8");
    return validated;
  }

  private validate(config: DesktopConfig): DesktopConfig {
    return {
      serverUrl: normalizeServerUrl(config.serverUrl),
      clientPath: String(config.clientPath ?? "").trim(),
      chromePath: String(config.chromePath || "auto").trim(),
    };
  }
}
