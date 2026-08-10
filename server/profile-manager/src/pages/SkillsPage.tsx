import { Field } from "../components/Field";
import type { Skill } from "../types";

export function SkillsPage({ value, onChange }: { value: Skill[]; onChange: (value: Skill[]) => void }) {
  const update = (index: number, patch: Partial<Skill>) => onChange(value.map((item, i) => i === index ? { ...item, ...patch } : item));
  return (
    <div className="skills-list">
      {value.map((item, index) => (
        <article className="skill-row" key={index}>
          <Field label="技能"><input value={item.name} onChange={(e) => update(index, { name: e.target.value })} /></Field>
          <Field label="熟练度"><select value={item.level} onChange={(e) => update(index, { level: e.target.value })}><option value="beginner">beginner</option><option value="intermediate">intermediate</option><option value="advanced">advanced</option></select></Field>
          <Field label="分类"><input value={item.category} onChange={(e) => update(index, { category: e.target.value })} /></Field>
          <button className="danger icon" aria-label="删除技能" onClick={() => onChange(value.filter((_, i) => i !== index))}>×</button>
        </article>
      ))}
      <button className="add" onClick={() => onChange([...value, { name: "", level: "intermediate", category: "" }])}>＋ 添加技能</button>
    </div>
  );
}
