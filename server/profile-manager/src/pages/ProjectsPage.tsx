import { Field } from "../components/Field";
import type { Project } from "../types";

const emptyProject = (): Project => ({ id: `project_${Date.now()}`, name: "", role: "", tech_stack: [], description: "", keywords: [] });
const join = (items: string[]) => items.join(", ");
const split = (value: string) => value.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean);

export function ProjectsPage({ value, onChange }: { value: Project[]; onChange: (value: Project[]) => void }) {
  const update = (index: number, patch: Partial<Project>) => onChange(value.map((item, i) => i === index ? { ...item, ...patch } : item));
  return (
    <div className="stack">
      {value.map((item, index) => (
        <article className="entry-card project" key={item.id || index}>
          <header><div><span className="entry-index">项目 {index + 1}</span><h3>{item.name || "未命名项目"}</h3></div><button className="danger" onClick={() => onChange(value.filter((_, i) => i !== index))}>删除</button></header>
          <div className="form-grid">
            <Field label="项目名称"><input value={item.name} onChange={(e) => update(index, { name: e.target.value })} /></Field>
            <Field label="角色"><input value={item.role} onChange={(e) => update(index, { role: e.target.value })} /></Field>
            <Field label="技术栈" wide><input value={join(item.tech_stack)} placeholder="Qwen, FastAPI, Playwright" onChange={(e) => update(index, { tech_stack: split(e.target.value) })} /></Field>
            <Field label="关键词" wide><input value={join(item.keywords)} placeholder="LLM, AI Agent" onChange={(e) => update(index, { keywords: split(e.target.value) })} /></Field>
            <Field label="项目描述" wide><textarea rows={5} value={item.description} onChange={(e) => update(index, { description: e.target.value })} /></Field>
          </div>
        </article>
      ))}
      <button className="add" onClick={() => onChange([...value, emptyProject()])}>＋ 添加项目</button>
    </div>
  );
}
