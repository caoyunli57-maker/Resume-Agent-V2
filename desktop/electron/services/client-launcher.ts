import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { ClientState, DesktopConfig } from "./types.js";
import type { TokenRequest } from "./token-usage-store.js";

export type SpawnClient = typeof spawn;

export interface ClientLauncherOptions {
  appPath: string;
  resourcesPath: string;
  userDataPath: string;
  executablePath: string;
  packaged: boolean;
  spawnClient?: SpawnClient;
}

export class ClientLauncher extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | null = null;
  private currentState: ClientState = "stopped";
  private readonly spawnClient: SpawnClient;
  private stateOutputBuffer = "";

  constructor(private readonly options: ClientLauncherOptions) {
    super();
    this.spawnClient = options.spawnClient ?? spawn;
  }

  state(): ClientState {
    return this.currentState;
  }

  resolveClientPath(config: DesktopConfig): string {
    if (config.clientPath) return resolve(config.clientPath);
    return this.options.packaged
      ? join(this.options.resourcesPath, "client")
      : resolve(this.options.appPath, "..", "client");
  }

  start(config: DesktopConfig): { started: boolean; clientPath: string } {
    if (this.child && !this.child.killed) {
      return { started: false, clientPath: this.resolveClientPath(config) };
    }
    const clientPath = this.resolveClientPath(config);
    const entry = join(clientPath, "src", "main.ts");
    const tsxCli = join(clientPath, "node_modules", "tsx", "dist", "cli.mjs");
    if (!existsSync(entry) || !existsSync(tsxCli)) {
      throw new Error(`Windows Client not found: ${clientPath}`);
    }

    this.setState("starting");
    const child = this.spawnClient(this.options.executablePath, [tsxCli, entry], {
      cwd: clientPath,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        AGENT_SERVER_URL: config.serverUrl,
        RESUME_AGENT_BROWSER_DATA_DIR: join(this.options.userDataPath, "browser-data"),
        RESUME_AGENT_DEBUG_DIR: join(this.options.userDataPath, "debug"),
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    }) as ChildProcessWithoutNullStreams;
    this.child = child;
    child.stdout.on("data", (chunk) => this.emitLog(String(chunk), "stdout"));
    child.stderr.on("data", (chunk) => this.emitLog(String(chunk), "stderr"));
    child.once("spawn", () => this.setState("running"));
    child.once("error", (error) => {
      this.emitLog(error.message, "stderr");
      this.setState("error");
    });
    child.once("exit", () => {
      this.child = null;
      this.setState("stopped");
    });
    return { started: true, clientPath };
  }

  command(command: string): boolean {
    const allowed = new Set(["scan", "help", "quit", "continue", "confirm", "cancel", "y", "n", ""]);
    if (!allowed.has(command) || !this.child?.stdin.writable) return false;
    this.child.stdin.write(`${command}\n`);
    return true;
  }

  stop(): boolean {
    if (!this.child) return false;
    this.setState("stopping");
    if (this.child.stdin.writable) this.child.stdin.write("quit\n");
    const child = this.child;
    setTimeout(() => {
      if (this.child === child && !child.killed) child.kill();
    }, 5_000).unref();
    return true;
  }

  private emitLog(value: string, stream: "stdout" | "stderr"): void {
    const clean = value.replace(/\u001b\[[0-9;]*m/g, "");
    const combined = this.stateOutputBuffer + clean;
    const lines = combined.split(/\r?\n/);
    this.stateOutputBuffer = lines.pop() ?? "";
    for (const line of lines) {
      const match = line.match(/^\[desktop-state\] (ready|scanning|waiting-login|planning|perceiving|deciding|waiting-confirmation|filling|completed)$/);
      if (match) this.emit("workflow-state", match[1]);
      const usageMatch = line.match(/^\[deepseek-usage\]\s+(\{.*\})$/);
      if (usageMatch) {
        try {
          const usage = JSON.parse(usageMatch[1]) as TokenRequest;
          if (
            typeof usage.model === "string" &&
            typeof usage.promptTokens === "number" &&
            typeof usage.completionTokens === "number" &&
            typeof usage.totalTokens === "number"
          ) {
            this.emit("token-usage", usage);
          }
        } catch {
          // Keep the client running if a future version changes the usage log.
        }
      }
    }
    this.emit("log", { stream, text: clean, time: new Date().toISOString() });
  }

  private setState(state: ClientState): void {
    this.currentState = state;
    this.emit("state", state);
  }
}
