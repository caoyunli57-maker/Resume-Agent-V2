import { useEffect, useState } from "react";
import type { ExperienceEntry, ExperienceProfile as ExperienceProfileData } from "../types";

const toMonthInput = (value: string) => value.trim().replace(".", "-");
const toStoredMonth = (value: string) => value.trim().replace("-", ".");
const emptyExperience = (): ExperienceEntry => ({
  company: "", position: "", department: "", start: "", end: "", description: "",
});

interface Props {
  value: ExperienceProfileData | null;
  saving: boolean;
  onReload: () => Promise<void>;
  onSave: (profile: ExperienceProfileData) => Promise<void>;
}

export function ExperienceProfile({ value, saving, onReload, onSave }: Props) {
  const [entries, setEntries] = useState<ExperienceEntry[]>([]);
  useEffect(() => {
    if (!value) return;
    setEntries(value.experience.map((entry) => ({
      ...entry,
      start: toMonthInput(entry.start ?? ""),
      end: toMonthInput(entry.end ?? ""),
    })));
  }, [value]);
  const update = (index: number, key: keyof ExperienceEntry, next: string) =>
    setEntries((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, [key]: next } : entry));
  const remove = (index: number) => setEntries((current) => current.filter((_entry, entryIndex) => entryIndex !== index));
  const save = () => {
    const incomplete = entries.findIndex((entry) => !entry.company.trim() || !entry.position.trim() || !entry.description.trim());
    if (incomplete >= 0) {
      window.alert(`第 ${incomplete + 1} 条实习经历缺少单位、岗位或经历描述。`);
      return;
    }
    void onSave({ experience: entries.map((entry) => ({
      ...entry,
      start: toStoredMonth(entry.start),
      end: toStoredMonth(entry.end),
    })) });
  };

  return <>
    <header className="page-header"><div><span className="eyebrow">PROFILE SOURCE</span><h1>实习经历</h1><p>每一条记录都会驱动招聘页面自动新增并填写对应的实习或工作经历栏。</p></div><button className="date-chip" onClick={() => void onReload()}>重新加载</button></header>
    {!value ? <div className="empty"><strong>正在加载实习经历…</strong></div> : <section className="profile-panel">
      {entries.length === 0 && <div className="empty profile-empty"><strong>暂无实习经历</strong><span>没有实习时可以保持为空，系统不会虚构经历。</span></div>}
      {entries.map((entry, index) => <article className="profile-section education-card" key={`${entry.company}-${index}`}>
        <div className="education-heading"><h2>实习经历 {index + 1}</h2><button className="text-danger" onClick={() => remove(index)}>删除此条</button></div>
        <div className="profile-grid">
          <label className="profile-field"><span>单位名称 *</span><input value={entry.company} onChange={(event) => update(index, "company", event.target.value)} /></label>
          <label className="profile-field"><span>岗位名称 *</span><input value={entry.position} onChange={(event) => update(index, "position", event.target.value)} /></label>
          <label className="profile-field"><span>部门</span><input value={entry.department} onChange={(event) => update(index, "department", event.target.value)} /></label>
          <label className="profile-field"><span>开始时间</span><input type="month" value={entry.start} onChange={(event) => update(index, "start", event.target.value)} /></label>
          <label className="profile-field"><span>结束时间</span><input type="month" value={entry.end} onChange={(event) => update(index, "end", event.target.value)} /></label>
          <label className="profile-field profile-field-wide"><span>经历描述 *</span><textarea value={entry.description} onChange={(event) => update(index, "description", event.target.value)} /></label>
        </div>
      </article>)}
      <div className="education-actions"><button className="secondary" onClick={() => setEntries((current) => [...current, emptyExperience()])}>+ 新增实习经历</button><button className="primary" disabled={saving} onClick={save}>{saving ? "保存中…" : "保存实习经历"}</button></div>
    </section>}
  </>;
}
