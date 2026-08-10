import { useEffect, useMemo, useState } from "react";
import { loadSection, saveSection } from "./api";
import { CompletionCard } from "./components/CompletionCard";
import { SaveBar } from "./components/Field";
import { BasicPage } from "./pages/BasicPage";
import { EducationPage } from "./pages/EducationPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { SkillsPage } from "./pages/SkillsPage";
import type { ProfileData, Section } from "./types";

const tabs: Array<{ id: Section; label: string; caption: string }> = [
  { id: "basic", label: "基础信息", caption: "联系方式与个人主页" },
  { id: "education", label: "教育经历", caption: "支持多段教育背景" },
  { id: "projects", label: "项目经历", caption: "管理真实项目与技术栈" },
  { id: "skills", label: "技能", caption: "技能、熟练度和分类" },
];

export default function App() {
  const [active, setActive] = useState<Section>("basic");
  const [data, setData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    Promise.all([
      loadSection("basic"),
      loadSection("education"),
      loadSection("projects"),
      loadSection("skills"),
    ])
      .then(([basic, education, projects, skills]) => setData({ basic, education, projects, skills }))
      .catch((error: Error) => setMessage(`加载失败：${error.message}`))
      .finally(() => setLoading(false));
  }, []);

  const activeTab = useMemo(() => tabs.find((tab) => tab.id === active)!, [active]);
  const save = async () => {
    if (!data) return;
    setSaving(true);
    setMessage("");
    try {
      await saveSection(active, data[active] as never);
      setMessage("已保存，下一次自动填写将立即使用最新资料");
    } catch (error) {
      setMessage(`保存失败：${error instanceof Error ? error.message : "未知错误"}`);
    } finally {
      setSaving(false);
    }
  };

  const update = <S extends Section>(section: S, value: ProfileData[S]) => {
    setData((current) => current ? { ...current, [section]: value } : current);
    setMessage("");
  };

  return (
    <div className="app-shell">
      <aside>
        <div className="brand"><div className="brand-mark">R</div><div><strong>Resume-Agent</strong><span>Personal Profile</span></div></div>
        <nav>{tabs.map((tab) => <button className={active === tab.id ? "active" : ""} key={tab.id} onClick={() => { setActive(tab.id); setMessage(""); }}><span>{tab.label}</span><small>{tab.caption}</small></button>)}</nav>
        <div className="local-note"><span>本地模式</span><p>资料仅保存在你的 Linux Server，不提供云同步。</p></div>
      </aside>
      <main>
        <header className="page-head"><div><span className="eyebrow">PERSONAL KNOWLEDGE BASE</span><h1>Resume-Agent Profile</h1><p>维护一次，后续招聘表单自动使用最新个人资料。</p></div><div className="server-state"><i />Profile API 已连接</div></header>
        <CompletionCard data={data} />
        <section className="editor-panel">
          <div className="editor-title"><div><h2>{activeTab.label}</h2><p>{activeTab.caption}</p></div></div>
          {loading && <div className="empty-state">正在加载个人资料…</div>}
          {!loading && !data && <div className="empty-state">无法加载资料，请确认 Linux Server 正在运行。</div>}
          {data && active === "basic" && <BasicPage value={data.basic} onChange={(value) => update("basic", value)} />}
          {data && active === "education" && <EducationPage value={data.education.education} onChange={(education) => update("education", { ...data.education, education })} />}
          {data && active === "projects" && <ProjectsPage value={data.projects.projects} onChange={(projects) => update("projects", { ...data.projects, projects })} />}
          {data && active === "skills" && <SkillsPage value={data.skills.skills} onChange={(skills) => update("skills", { ...data.skills, skills })} />}
          {data && <SaveBar saving={saving} message={message} onSave={save} />}
        </section>
      </main>
    </div>
  );
}
