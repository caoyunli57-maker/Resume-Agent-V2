import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkV2Health, loadEducationProfile, profileDirectory } from "../electron/services/local-v2-service";
import { TokenUsageStore } from "../electron/services/token-usage-store";

describe("RM-V2 desktop services", () => {
  it("reads the private profile directory without exposing the API key", () => {
    const root = mkdtempSync(join(tmpdir(), "rm-v2-desktop-"));
    const client = join(root, "client");
    const profile = join(root, "private-profile");
    mkdirSync(join(client, "src"), { recursive: true });
    mkdirSync(join(client, "node_modules", "tsx", "dist"), { recursive: true });
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(client, "src", "main.ts"), "", "utf8");
    writeFileSync(join(client, "node_modules", "tsx", "dist", "cli.mjs"), "", "utf8");
    writeFileSync(join(client, ".env"), [
      "RESUME_AGENT_LLM_PROVIDER=deepseek",
      "DEEPSEEK_API_KEY=<test-key>",
      `RESUME_AGENT_PROFILE_DIR=${profile}`,
    ].join("\n"), "utf8");
    for (const section of ["basic", "education", "projects", "experience", "skills", "certificates", "research", "preferences"]) {
      const payload = section === "education" ? { education: [{ school: "A" }, { school: "B" }] } : {};
      writeFileSync(join(profile, `${section}.json`), JSON.stringify(payload), "utf8");
    }

    expect(profileDirectory(client)).toBe(profile);
    expect(checkV2Health(client)).toMatchObject({ ready: true, status: "ready" });
    expect(loadEducationProfile(client).education).toHaveLength(2);
    expect(JSON.stringify(checkV2Health(client))).not.toContain("<test-key>");
  });

  it("persists session and cumulative token counts", () => {
    const root = mkdtempSync(join(tmpdir(), "rm-v2-tokens-"));
    const path = join(root, "tokens.json");
    const store = new TokenUsageStore(path);
    const snapshot = store.add({ model: "test", promptTokens: 80, completionTokens: 20, totalTokens: 100, httpMs: 10 });
    expect(snapshot.session).toMatchObject({ promptTokens: 80, completionTokens: 20, totalTokens: 100, requests: 1 });
    expect(snapshot.cumulative.totalTokens).toBe(100);
    const reloaded = new TokenUsageStore(path).snapshot();
    expect(reloaded.session.totalTokens).toBe(0);
    expect(reloaded.cumulative.totalTokens).toBe(100);
    expect(readFileSync(path, "utf8")).toContain('"totalTokens": 100');
  });
});
