import { Field } from "../components/Field";
import type { Education } from "../types";

const emptyEducation = (): Education => ({ school: "", major: "", major_category: "", subject_category: "", degree: "", start: "", end: "" });

export function EducationPage({ value, onChange }: { value: Education[]; onChange: (value: Education[]) => void }) {
  const update = (index: number, patch: Partial<Education>) => onChange(value.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  return (
    <div className="stack">
      {value.map((item, index) => (
        <article className="entry-card" key={index}>
          <header><div><span className="entry-index">教育 {index + 1}</span><h3>{item.school || "未命名教育经历"}</h3></div><button className="danger" onClick={() => onChange(value.filter((_, i) => i !== index))}>删除</button></header>
          <div className="form-grid">
            <Field label="学校"><input value={item.school} onChange={(e) => update(index, { school: e.target.value })} /></Field>
            <Field label="专业"><input value={item.major} onChange={(e) => update(index, { major: e.target.value })} /></Field>
            <Field label="专业类别"><input value={item.major_category} placeholder="例如：计算机类 / 管理科学类" onChange={(e) => update(index, { major_category: e.target.value })} /></Field>
            <Field label="学科门类"><input value={item.subject_category} placeholder="例如：工学 / 理学" onChange={(e) => update(index, { subject_category: e.target.value })} /></Field>
            <Field label="学历"><input value={item.degree} onChange={(e) => update(index, { degree: e.target.value })} /></Field>
            <Field label="入学时间"><input value={item.start} placeholder="2024.09" onChange={(e) => update(index, { start: e.target.value })} /></Field>
            <Field label="毕业时间"><input value={item.end} placeholder="2027.06" onChange={(e) => update(index, { end: e.target.value })} /></Field>
          </div>
        </article>
      ))}
      <button className="add" onClick={() => onChange([...value, emptyEducation()])}>＋ 添加教育经历</button>
    </div>
  );
}
