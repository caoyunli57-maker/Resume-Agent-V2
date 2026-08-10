import { useCallback, useEffect, useState } from "react";
import { Sidebar, type PageId } from "./components/Sidebar";
import { Applications } from "./pages/Applications";
import { BasicProfile } from "./pages/BasicProfile";
import { Dashboard } from "./pages/Dashboard";
import { EducationProfile } from "./pages/EducationProfile";
import { ExperienceProfile } from "./pages/ExperienceProfile";
import { ProjectsProfile } from "./pages/ProjectsProfile";
import { Settings } from "./pages/Settings";
import { DeclarationsProfile } from "./pages/DeclarationsProfile";
import type { ApplicationRecord, BasicProfile as BasicProfileData, ClientLogEntry, ClientState, ComplianceDeclarations, DesktopConfig, EducationProfile as EducationProfileData, ExperienceProfile as ExperienceProfileData, FillSummary, ProjectsProfile as ProjectsProfileData, ServerHealth, TokenUsageSnapshot, WorkflowState } from "./types";

const emptySummary: FillSummary = { fieldCount: 0, planCount: 0, successCount: 0, skipCount: 0, verifySuccessCount: 0, duration: 0 };
const emptyTokens: TokenUsageSnapshot = {
  session: { promptTokens: 0, completionTokens: 0, totalTokens: 0, requests: 0 },
  cumulative: { promptTokens: 0, completionTokens: 0, totalTokens: 0, requests: 0 },
  lastRequest: null,
};

export default function App() {
  const [page, setPage] = useState<PageId>("dashboard");
  const [config, setConfig] = useState<DesktopConfig | null>(null);
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [completion, setCompletion] = useState(0);
  const [basicProfile, setBasicProfile] = useState<BasicProfileData | null>(null);
  const [educationProfile, setEducationProfile] = useState<EducationProfileData | null>(null);
  const [experienceProfile, setExperienceProfile] = useState<ExperienceProfileData | null>(null);
  const [projectsProfile, setProjectsProfile] = useState<ProjectsProfileData | null>(null);
  const [clientState, setClientState] = useState<ClientState>("stopped");
  const [workflowState, setWorkflowState] = useState<WorkflowState>("ready");
  const [summary, setSummary] = useState<FillSummary>(emptySummary);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [logs, setLogs] = useState<ClientLogEntry[]>([]);
  const [tokens, setTokens] = useState<TokenUsageSnapshot>(emptyTokens);
  const [busy, setBusy] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const [server, fill, records] = await Promise.all([
      window.resumeAgent.checkServer(), window.resumeAgent.getFillSummary(), window.resumeAgent.getApplications(),
    ]);
    setHealth(server); setSummary(fill); setApplications(records);
    if (server.ready) {
      try { setCompletion((await window.resumeAgent.getProfileCompletion()).percent); } catch { setCompletion(0); }
    }
  }, []);
  const loadBasicProfile = useCallback(async () => {
    try { setBasicProfile(await window.resumeAgent.getBasicProfile()); }
    catch (error) { setNotice(error instanceof Error ? error.message : "个人资料加载失败"); }
  }, []);
  const loadEducationProfile = useCallback(async () => {
    try { setEducationProfile(await window.resumeAgent.getEducationProfile()); }
    catch (error) { setNotice(error instanceof Error ? error.message : "教育经历加载失败"); }
  }, []);
  const loadProjectsProfile = useCallback(async () => {
    try { setProjectsProfile(await window.resumeAgent.getProjectsProfile()); }
    catch (error) { setNotice(error instanceof Error ? error.message : "项目经历加载失败"); }
  }, []);
  const loadExperienceProfile = useCallback(async () => {
    try { setExperienceProfile(await window.resumeAgent.getExperienceProfile()); }
    catch (error) { setNotice(error instanceof Error ? error.message : "实习经历加载失败"); }
  }, []);

  useEffect(() => {
    void window.resumeAgent.getConfig().then(setConfig);
    void window.resumeAgent.getClientState().then(setClientState);
    void window.resumeAgent.getTokenUsage().then(setTokens);
    void refresh(); void loadBasicProfile(); void loadEducationProfile(); void loadExperienceProfile(); void loadProjectsProfile();
    const interval = window.setInterval(() => void refresh(), 8_000);
    const offLog = window.resumeAgent.onClientLog((entry) => setLogs((current) => [...current.slice(-300), entry]));
    const offState = window.resumeAgent.onClientState((state) => { setClientState(state); void refresh(); });
    const offWorkflowState = window.resumeAgent.onWorkflowState(setWorkflowState);
    const offTokenUsage = window.resumeAgent.onTokenUsage(setTokens);
    return () => { window.clearInterval(interval); offLog(); offState(); offWorkflowState(); offTokenUsage(); };
  }, [refresh, loadBasicProfile, loadEducationProfile, loadExperienceProfile, loadProjectsProfile]);

  const action = async (work: () => Promise<unknown>, success = "") => {
    setBusy(true); setNotice("");
    try { await work(); if (success) setNotice(success); }
    catch (error) { setNotice(error instanceof Error ? error.message : "操作失败"); }
    finally { setBusy(false); }
  };
  const sendCommand = async (command: string) => {
    const sent = await window.resumeAgent.sendClientCommand(command);
    if (!sent) throw new Error("命令发送失败：请确认填写助手仍在运行。");
  };
  const saveProfile = async (profile: BasicProfileData) => {
    setProfileSaving(true); setNotice("");
    try { await window.resumeAgent.saveBasicProfile(profile); setBasicProfile(profile); setNotice("个人信息已保存并立即生效。"); await refresh(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "个人资料保存失败"); }
    finally { setProfileSaving(false); }
  };
  const saveEducationProfile = async (profile: EducationProfileData) => {
    setProfileSaving(true); setNotice("");
    try { await window.resumeAgent.saveEducationProfile(profile); setEducationProfile(profile); setNotice("教育经历已保存并立即生效。"); await refresh(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "教育经历保存失败"); }
    finally { setProfileSaving(false); }
  };
  const saveDeclarations = async (declarations: ComplianceDeclarations) => {
    if (!basicProfile) { setNotice("基础资料尚未加载，请稍后重试。"); return; }
    setProfileSaving(true); setNotice("");
    const profile = { ...basicProfile, declarations };
    try { await window.resumeAgent.saveBasicProfile(profile); setBasicProfile(profile); setNotice("合规声明已保存并立即生效。"); await refresh(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "合规声明保存失败"); }
    finally { setProfileSaving(false); }
  };
  const saveProjectsProfile = async (profile: ProjectsProfileData) => {
    setProfileSaving(true); setNotice("");
    try { await window.resumeAgent.saveProjectsProfile(profile); setProjectsProfile(profile); setNotice("项目经历已保存并立即生效。"); await refresh(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "项目经历保存失败"); }
    finally { setProfileSaving(false); }
  };
  const saveExperienceProfile = async (profile: ExperienceProfileData) => {
    setProfileSaving(true); setNotice("");
    try { await window.resumeAgent.saveExperienceProfile(profile); setExperienceProfile(profile); setNotice("实习经历已保存并立即生效。"); await refresh(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "实习经历保存失败"); }
    finally { setProfileSaving(false); }
  };

  return <div className="app-shell"><Sidebar active={page} onChange={setPage} /><main className="main-content">
    {notice && <div className="notice"><span>{notice}</span><button onClick={() => setNotice("")}>×</button></div>}
    {page === "dashboard" && <Dashboard health={health} profilePercent={completion} clientState={clientState} workflowState={workflowState} summary={summary} tokens={tokens} logs={logs} busy={busy} onProfile={() => setPage("profile")} onStart={() => void action(() => window.resumeAgent.startClient(), "填写助手已启动，请在 Chrome 中完成人工登录。")} onCommand={(command) => void action(() => sendCommand(command), command === "continue" ? "已确认登录完成。" : "已开始扫描当前页面。")} onStop={() => void action(() => window.resumeAgent.stopClient(), "填写助手正在停止。")} />}
    {page === "profile" && <BasicProfile value={basicProfile} saving={profileSaving} onReload={loadBasicProfile} onSave={saveProfile} />}
    {page === "education" && <EducationProfile value={educationProfile} saving={profileSaving} onReload={loadEducationProfile} onSave={saveEducationProfile} />}
    {page === "experience" && <ExperienceProfile value={experienceProfile} saving={profileSaving} onReload={loadExperienceProfile} onSave={saveExperienceProfile} />}
    {page === "projects" && <ProjectsProfile value={projectsProfile} saving={profileSaving} onReload={loadProjectsProfile} onSave={saveProjectsProfile} />}
    {page === "declarations" && <DeclarationsProfile value={basicProfile?.declarations} saving={profileSaving} onReload={loadBasicProfile} onSave={saveDeclarations} />}
    {page === "applications" && <Applications records={applications} />}
    {page === "settings" && <Settings config={config} onSave={async (next) => { const saved = await window.resumeAgent.saveConfig(next); setConfig(saved); setNotice("配置已保存。"); await refresh(); }} onSelectClient={() => window.resumeAgent.selectClientPath()} onOpenEnvironment={() => window.resumeAgent.openEnvironmentFile()} />}
  </main></div>;
}
