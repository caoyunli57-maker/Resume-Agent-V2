import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ClientLauncher } from "./services/client-launcher.js";
import { ConfigStore } from "./services/config-store.js";
import { checkV2Health, environmentPath, loadBasicProfile, loadEducationProfile, loadExperienceProfile, loadProjectsProfile, profileCompletion, profileDirectory, saveBasicProfile, saveEducationProfile, saveExperienceProfile, saveProjectsProfile } from "./services/local-v2-service.js";
import { readApplicationRecords, readFillSummary } from "./services/report-reader.js";
import { TokenUsageStore, type TokenRequest } from "./services/token-usage-store.js";
import type { DesktopConfig } from "./services/types.js";

const moduleDir = dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | null = null;
let configStore: ConfigStore;
let launcher: ClientLauncher;
let tokenUsageStore: TokenUsageStore;

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 980,
    minHeight: 680,
    show: false,
    backgroundColor: "#f2f6f3",
    title: "Resume-Agent",
    webPreferences: {
      preload: join(moduleDir, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.setMenuBarVisibility(false);
  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const allowed = devUrl ? url.startsWith(devUrl) : url.startsWith("file:");
    if (!allowed) event.preventDefault();
  });
  if (process.env.VITE_DEV_SERVER_URL) {
    void window.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void window.loadFile(join(moduleDir, "..", "dist", "index.html"));
  }
  return window;
}

function debugDirectories(config: DesktopConfig): string[] {
  const directories = [join(app.getPath("userData"), "debug")];
  const clientPath = launcher.resolveClientPath(config);
  directories.push(join(clientPath, "debug"));
  return directories;
}

function registerIpc(): void {
  ipcMain.handle("config:get", () => configStore.load());
  ipcMain.handle("config:save", (_event, config: DesktopConfig) => configStore.save(config));
  ipcMain.handle("config:select-client", async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "选择 resume-agent-client 目录",
      properties: ["openDirectory"],
    });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle("config:open-env", async () => {
    const clientPath = launcher.resolveClientPath(configStore.load());
    const path = environmentPath(clientPath);
    if (!existsSync(path)) {
      const example = `${path}.example`;
      if (!existsSync(example)) throw new Error(`配置模板不存在：${example}`);
      copyFileSync(example, path);
    }
    const error = await shell.openPath(path);
    if (error) throw new Error(error);
    return path;
  });
  const currentClientPath = () => launcher.resolveClientPath(configStore.load());
  ipcMain.handle("server:health", async () => checkV2Health(currentClientPath()));
  ipcMain.handle("profile:completion", async () => profileCompletion(currentClientPath()));
  ipcMain.handle("profile:basic:get", async () => loadBasicProfile(currentClientPath()));
  ipcMain.handle("profile:basic:save", async (_event, profile) => saveBasicProfile(currentClientPath(), profile));
  ipcMain.handle("profile:education:get", async () => loadEducationProfile(currentClientPath()));
  ipcMain.handle("profile:education:save", async (_event, profile) => saveEducationProfile(currentClientPath(), profile));
  ipcMain.handle("profile:projects:get", async () => loadProjectsProfile(currentClientPath()));
  ipcMain.handle("profile:projects:save", async (_event, profile) => saveProjectsProfile(currentClientPath(), profile));
  ipcMain.handle("profile:experience:get", async () => loadExperienceProfile(currentClientPath()));
  ipcMain.handle("profile:experience:save", async (_event, profile) => saveExperienceProfile(currentClientPath(), profile));
  ipcMain.handle("profile:open", async () => {
    const error = await shell.openPath(profileDirectory(currentClientPath()));
    if (error) throw new Error(error);
    return true;
  });
  ipcMain.handle("client:start", async () => {
    const config = configStore.load();
    const health = checkV2Health(launcher.resolveClientPath(config));
    if (!health.ready) throw new Error(health.error ?? "RM-V2 环境未就绪。");
    return launcher.start(config);
  });
  ipcMain.handle("client:command", (_event, command: string) => launcher.command(command));
  ipcMain.handle("client:stop", () => launcher.stop());
  ipcMain.handle("client:state", () => launcher.state());
  ipcMain.handle("tokens:get", () => tokenUsageStore.snapshot());
  ipcMain.handle("reports:summary", () => {
    const config = configStore.load();
    return readFillSummary(debugDirectories(config));
  });
  ipcMain.handle("reports:applications", () => {
    const config = configStore.load();
    return readApplicationRecords(debugDirectories(config));
  });
}

app.whenReady().then(() => {
  configStore = new ConfigStore(join(app.getPath("userData"), "desktop-config.json"));
  launcher = new ClientLauncher({
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
    userDataPath: app.getPath("userData"),
    executablePath: process.execPath,
    packaged: app.isPackaged,
  });
  tokenUsageStore = new TokenUsageStore(join(app.getPath("userData"), "token-usage.json"));
  mainWindow = createMainWindow();
  launcher.on("log", (entry) => mainWindow?.webContents.send("client:log", entry));
  launcher.on("state", (state) => mainWindow?.webContents.send("client:state-changed", state));
  launcher.on("workflow-state", (state) => mainWindow?.webContents.send("client:workflow-state", state));
  launcher.on("token-usage", (request: TokenRequest) => {
    const snapshot = tokenUsageStore.add(request);
    mainWindow?.webContents.send("client:token-usage", snapshot);
  });
  registerIpc();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow();
  });
});

app.on("before-quit", () => launcher?.stop());
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
