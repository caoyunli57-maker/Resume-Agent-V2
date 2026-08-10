import { contextBridge, ipcRenderer } from "electron";

const api = {
  getConfig: () => ipcRenderer.invoke("config:get"),
  saveConfig: (config: unknown) => ipcRenderer.invoke("config:save", config),
  selectClientPath: () => ipcRenderer.invoke("config:select-client"),
  openEnvironmentFile: () => ipcRenderer.invoke("config:open-env"),
  checkServer: () => ipcRenderer.invoke("server:health"),
  getProfileCompletion: () => ipcRenderer.invoke("profile:completion"),
  openProfile: () => ipcRenderer.invoke("profile:open"),
  getBasicProfile: () => ipcRenderer.invoke("profile:basic:get"),
  saveBasicProfile: (profile: unknown) => ipcRenderer.invoke("profile:basic:save", profile),
  getEducationProfile: () => ipcRenderer.invoke("profile:education:get"),
  saveEducationProfile: (profile: unknown) => ipcRenderer.invoke("profile:education:save", profile),
  getProjectsProfile: () => ipcRenderer.invoke("profile:projects:get"),
  saveProjectsProfile: (profile: unknown) => ipcRenderer.invoke("profile:projects:save", profile),
  getExperienceProfile: () => ipcRenderer.invoke("profile:experience:get"),
  saveExperienceProfile: (profile: unknown) => ipcRenderer.invoke("profile:experience:save", profile),
  startClient: () => ipcRenderer.invoke("client:start"),
  sendClientCommand: (command: string) => ipcRenderer.invoke("client:command", command),
  stopClient: () => ipcRenderer.invoke("client:stop"),
  getClientState: () => ipcRenderer.invoke("client:state"),
  getTokenUsage: () => ipcRenderer.invoke("tokens:get"),
  getFillSummary: () => ipcRenderer.invoke("reports:summary"),
  getApplications: () => ipcRenderer.invoke("reports:applications"),
  onClientLog: (callback: (entry: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, entry: unknown) => callback(entry);
    ipcRenderer.on("client:log", listener);
    return () => ipcRenderer.removeListener("client:log", listener);
  },
  onClientState: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state);
    ipcRenderer.on("client:state-changed", listener);
    return () => ipcRenderer.removeListener("client:state-changed", listener);
  },
  onWorkflowState: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state);
    ipcRenderer.on("client:workflow-state", listener);
    return () => ipcRenderer.removeListener("client:workflow-state", listener);
  },
  onTokenUsage: (callback: (usage: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, usage: unknown) => callback(usage);
    ipcRenderer.on("client:token-usage", listener);
    return () => ipcRenderer.removeListener("client:token-usage", listener);
  },
};

contextBridge.exposeInMainWorld("resumeAgent", api);
