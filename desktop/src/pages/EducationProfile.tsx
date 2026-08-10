import { useEffect, useState } from "react";
import type { EducationEntry, EducationProfile as EducationProfileData } from "../types";

const emptyEntry = (): EducationEntry => ({
  city: "", school: "", major_category: "", major: "", education_level: "", degree: "", study_mode: "", start: "", end: "",
});
const toMonthInput = (value: string) => value.trim().replace(".", "-");
const toStoredMonth = (value: string) => value.trim().replace("-", ".");

const degreeValue = (value: string) => {
  if (value.includes("博士")) return "博士";
  if (value.includes("硕士")) return "硕士";
  if (value.includes("本科")) return "本科";
  if (value.includes("大专") || value.includes("专科")) return "大专";
  return value;
};

interface Props {
  value: EducationProfileData | null;
  saving: boolean;
  onReload: () => Promise<void>;
  onSave: (profile: EducationProfileData) => Promise<void>;
}

export function EducationProfile({ value, saving, onReload, onSave }: Props) {
  const [entries, setEntries] = useState<EducationEntry[]>([]);
  useEffect(() => { if (value) setEntries((value.education ?? []).map((entry) => ({
    ...entry,
    start: toMonthInput(entry.start ?? ""),
    end: toMonthInput(entry.end ?? ""),
  }))); }, [value]);
  const update = (index: number, key: keyof EducationEntry, next: string) => setEntries((current) => current.map((entry, entryIndex) => {
    if (entryIndex !== index) return entry;
    const updated = { ...entry, [key]: next };
    if (key === "education_level") updated.degree = degreeValue(next);
    return updated;
  }));
  const remove = (index: number) => setEntries((current) => current.filter((_entry, entryIndex) => entryIndex !== index));
  const field = (index: number, key: keyof EducationEntry, label: string, placeholder = "") => <label className="profile-field"><span>{label}</span><input value={entries[index][key]} placeholder={placeholder} onChange={(event) => update(index, key, event.target.value)} /></label>;

  const save = () => {
    const incomplete = entries.findIndex((entry) => !entry.school || !entry.major || !entry.education_level || !entry.start || !entry.end);
    if (incomplete >= 0) {
      window.alert(`第 ${incomplete + 1} 条教育经历缺少必填项：学校名称、专业名称、学历、开始时间或结束时间。`);
      return;
    }
    void onSave({ education: entries.map((entry) => ({
      ...entry,
      degree: degreeValue(entry.education_level),
      start: toStoredMonth(entry.start),
      end: toStoredMonth(entry.end),
    })) });
  };

  return <>
    <header className="page-header"><div><span className="eyebrow">PROFILE SOURCE</span><h1>教育经历</h1><p>每条记录都会保存到填写来源；投递页面需要多条教育经历时，助手会按此顺序填写。</p></div><button className="date-chip" onClick={() => void onReload()}>重新加载</button></header>
    {!value ? <div className="empty"><strong>正在加载教育经历…</strong></div> : <section className="profile-panel">
      {entries.length === 0 && <div className="empty profile-empty"><strong>暂无教育经历</strong><span>点击“新增教育经历”录入第一条记录。</span></div>}
      {entries.map((entry, index) => <article className="profile-section education-card" key={`${index}-${entry.school}`}>
        <div className="education-heading"><h2>教育经历 {index + 1}</h2><button className="text-danger" onClick={() => remove(index)}>删除此条</button></div>
        <div className="profile-grid">
          {field(index, "city", "城市", "例如：贵阳")}
          {field(index, "school", "学校名称 *", "例如：示例大学")}
          {field(index, "major_category", "专业类别", "例如：计算机类")}
          {field(index, "major", "专业名称 *", "例如：软件工程")}
          <label className="profile-field"><span>学历 *</span><select value={entry.education_level} onChange={(event) => update(index, "education_level", event.target.value)}><option value="">请选择</option>{["小学", "初中", "中技（中专/技校/职高）", "高中", "大专", "本科", "硕士研究生", "博士研究生", "博士后"].map((option) => <option key={option}>{option}</option>)}</select></label>
          <label className="profile-field"><span>学习形式</span><select value={entry.study_mode} onChange={(event) => update(index, "study_mode", event.target.value)}><option value="">请选择</option>{["全日制", "非全日制", "统招", "成人教育", "自考", "其他"].map((option) => <option key={option}>{option}</option>)}</select></label>
          <label className="profile-field"><span>开始时间 *</span><input type="month" value={entry.start} onChange={(event) => update(index, "start", event.target.value)} /></label>
          <label className="profile-field"><span>结束时间 *</span><input type="month" value={entry.end} onChange={(event) => update(index, "end", event.target.value)} /></label>
        </div>
      </article>)}
      <div className="education-actions"><button className="secondary" onClick={() => setEntries((current) => [...current, emptyEntry()])}>+ 新增教育经历</button><button className="primary" disabled={saving} onClick={save}>{saving ? "保存中…" : "保存教育经历"}</button></div>
    </section>}
  </>;
}
