import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { ClientLauncher, type SpawnClient } from "../electron/services/client-launcher.js";
import { ConfigStore } from "../electron/services/config-store.js";
import { checkProfilePage, loadBasicProfile, profilePageUrl, saveBasicProfile } from "../electron/services/profile-service.js";
import { checkServerHealth } from "../electron/services/server-health.js";
import type { DesktopConfig } from "../electron/services/types.js";

const config: DesktopConfig = {
  serverUrl: "http://127.0.0.1:8001",
  clientPath: "",
  chromePath: "auto",
};

describe("Phase 16 desktop services", () => {
  it("detects a healthy Linux Server", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      status: "ok",
      version: "0.1",
      model: "Qwen2.5-7B-Instruct",
    }), { status: 200, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;

    const result = await checkServerHealth(config.serverUrl, fetchMock);

    expect(result.ready).toBe(true);
    expect(result.model).toBe("Qwen2.5-7B-Instruct");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8001/health",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("builds and verifies the existing Profile Manager page", async () => {
    const fetchMock = vi.fn(async () => new Response("<html>Profile</html>", { status: 200 })) as unknown as typeof fetch;

    expect(profilePageUrl("http://server:8001/")).toBe("http://server:8001/profile");
    await expect(checkProfilePage("http://server:8001", fetchMock)).resolves.toBe(true);
  });

  it("loads and saves the expanded basic profile", async () => {
    const profile = {
      name: "测试用户", gender: "男", birth_date: "2000-01-01", age: 26,
      phone: "DEMO_PHONE_NOT_REAL", phone_type: "手机", email: "demo_at_example.invalid",
      identity_document_type: "身份证", identity_document_number: "",
      native_place: "贵州", household_registration: "贵州贵阳", location: "成都",
      nationality: "中国", ethnicity: "汉族", political_status: "群众",
      marital_status: "未婚", github: "", blog: "",
    };
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return new Response(JSON.stringify({ saved: true, reloaded: true }), { status: 200 });
      return new Response(JSON.stringify(profile), { status: 200 });
    }) as unknown as typeof fetch;
    await expect(loadBasicProfile(config.serverUrl, fetchMock)).resolves.toMatchObject({ native_place: "贵州", political_status: "群众" });
    await expect(saveBasicProfile(config.serverUrl, profile, fetchMock)).resolves.toEqual({ saved: true, reloaded: true });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://127.0.0.1:8001/profile/basic",
      expect.objectContaining({ method: "PUT", body: JSON.stringify(profile) }),
    );
  });

  it("persists and reloads desktop configuration", () => {
    const directory = mkdtempSync(join(tmpdir(), "resume-agent-desktop-"));
    const path = join(directory, "desktop-config.json");
    const store = new ConfigStore(path);

    store.save(config);

    expect(store.load()).toEqual(config);
    expect(JSON.parse(readFileSync(path, "utf-8")).serverUrl).toBe(config.serverUrl);
  });

  it("launches the existing Windows Client with desktop-managed paths", () => {
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const stdin = { writable: true, write: vi.fn() };
    const child = Object.assign(new EventEmitter(), {
      stdout,
      stderr,
      stdin,
      killed: false,
      kill: vi.fn(),
    });
    const spawnSpy = vi.fn((_executable: string, _args: readonly string[], _options: Record<string, any>) => child);
    const spawnMock = spawnSpy as unknown as SpawnClient;
    const desktopPath = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const launcher = new ClientLauncher({
      appPath: desktopPath,
      resourcesPath: join(desktopPath, "resources"),
      userDataPath: join(desktopPath, ".test-user-data"),
      executablePath: "electron.exe",
      packaged: false,
      spawnClient: spawnMock,
    });

    const result = launcher.start(config);
    child.emit("spawn");

    expect(result.started).toBe(true);
    expect(result.clientPath).toBe(resolve(desktopPath, "..", "client"));
    expect(spawnSpy).toHaveBeenCalledOnce();
    const [executable, args, options] = spawnSpy.mock.calls[0];
    expect(executable).toBe("electron.exe");
    expect(args[1]).toMatch(/src[\\/]main\.ts$/);
    expect(options?.env?.AGENT_SERVER_URL).toBe(config.serverUrl);
    expect(options?.env?.RESUME_AGENT_BROWSER_DATA_DIR).toContain("browser-data");
    expect(launcher.command("scan")).toBe(true);
    expect(stdin.write).toHaveBeenCalledWith("scan\n");
    expect(launcher.command("continue")).toBe(true);
    expect(launcher.command("confirm")).toBe(true);
    expect(launcher.command("cancel")).toBe(true);

    const workflowStates: string[] = [];
    const tokenUsages: Array<Record<string, unknown>> = [];
    launcher.on("workflow-state", (state) => workflowStates.push(state));
    launcher.on("token-usage", (usage) => tokenUsages.push(usage as Record<string, unknown>));
    stdout.emit("data", "[desktop-state] planning\n");
    stdout.emit("data", "[desktop-state] waiting-confirmation\n");
    expect(workflowStates).toEqual(["planning", "waiting-confirmation"]);
    stdout.emit("data", '[deepseek-usage] {"model":"test","promptTokens":80,"completionTokens":20,"totalTokens":100,"httpMs":9}\n');
    expect(tokenUsages).toEqual([expect.objectContaining({ totalTokens: 100 })]);
  });
});
