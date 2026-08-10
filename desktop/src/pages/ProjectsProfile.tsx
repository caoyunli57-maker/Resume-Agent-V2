import { useEffect, useState } from "react";
import type { ProjectEntry, ProjectsProfile as ProjectsProfileData } from "../types";

const toMonthInput = (value: string) => value.trim().replace(".", "-");
const toStoredMonth = (value: string) => value.trim().replace("-", ".");
const emptyProject = (): ProjectEntry => ({
  id: `project-${Date.now()}`,
  name: "", role: "", start: "", end: "", description: "",
  tech_stack: [], keywords: [], responsibilities: [],
});

interface Props {
  value: ProjectsProfileData | null;
  saving: boolean;
  onReload: () => Promise<void>;
  onSave: (profile: ProjectsProfileData) => Promise<void>;
}

export function ProjectsProfile({ value, saving, onReload, onSave }: Props) {
  const [entries, setEntries] = useState<ProjectEntry[]>([]);
  useEffect(() => {
    if (!value) return;
    setEntries(value.projects.map((project) => ({
      ...project,
      start: toMonthInput(project.start ?? ""),
      end: toMonthInput(project.end ?? ""),
    })));
  }, [value]);
  const update = (index: number, key: keyof ProjectEntry, next: string) =>
    setEntries((current) => current.map((entry, entryIndex) =>
      entryIndex === index ? { ...entry, [key]: next } : entry
    ));
  const remove = (index: number) => setEntries((current) => current.filter((_entry, entryIndex) => entryIndex !== index));

  const save = () => {
    const incomplete = entries.findIndex((entry) => !entry.name.trim() || !entry.role.trim() || !entry.description.trim());
    if (incomplete >= 0) {
      window.alert(`第 ${incomplete + 1} 条项目经历缺少项目名称、职务或项目描述。`);
      return;
    }
    void onSave({
      projects: entries.map((entry) => ({
        ...entry,
        start: toStoredMonth(entry.start),
        end: toStoredMonth(entry.end),
      })),
    });
  };

  return <>
    <header className="page-header"><div><span className="eyebrow">PROFILE SOURCE</span><h1>项目经历</h1><p>按此顺序与招聘页面的项目经历逐条对应；空白时间不会被助手猜测。</p></div><button className="date-chip" onClick={() => void onReload()}>重新加载</button></header>
    {!value ? <div className="empty"><strong>正在加载项目经历…</strong></div> : <section className="profile-panel">
      {entries.length === 0 && <div className="empty profile-empty"><strong>暂无项目经历</strong></div>}
      {entries.map((entry, index) => <article className="profile-section education-card" key={entry.id || index}>
        <div className="education-heading"><h2>项目经历 {index + 1}</h2><button className="text-danger" onClick={() => remove(index)}>删除此条</button></div>
        <div className="profile-grid">
          <label className="profile-field"><span>项目名称 *</span><input value={entry.name} onChange={(event) => update(index, "name", event.target.value)} /></label>
          <label className="profile-field"><span>职务 *</span><input value={entry.role} onChange={(event) => update(index, "role", event.target.value)} /></label>
          <label className="profile-field"><span>开始时间</span><input type="month" value={entry.start} onChange={(event) => update(index, "start", event.target.value)} /></label>
          <label className="profile-field"><span>结束时间</span><input type="month" value={entry.end} onChange={(event) => update(index, "end", event.target.value)} /></label>
          <label className="profile-field profile-field-wide"><span>项目描述 *</span><textarea value={entry.description} onChange={(event) => update(index, "description", event.target.value)} /></label>
        </div>
      </article>)}
      <div className="education-actions"><button className="secondary" onClick={() => setEntries((current) => [...current, emptyProject()])}>+ 新增项目经历</button><button className="primary" disabled={saving} onClick={save}>{saving ? "保存中…" : "保存项目经历"}</button></div>
    </section>}
  </>;
}
