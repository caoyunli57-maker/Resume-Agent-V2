export type PageId = "dashboard" | "profile" | "education" | "experience" | "projects" | "declarations" | "applications" | "settings";

export function Sidebar({ active, onChange }: { active: PageId; onChange: (page: PageId) => void }) {
  const items: Array<{ id: PageId; icon: string; label: string }> = [
    { id: "dashboard", icon: "◈", label: "工作台" },
    { id: "profile", icon: "◉", label: "个人信息" },
    { id: "education", icon: "🎓", label: "教育经历" },
    { id: "experience", icon: "▤", label: "实习经历" },
    { id: "projects", icon: "◆", label: "项目经历" },
    { id: "declarations", icon: "✓", label: "合规声明" },
    { id: "applications", icon: "▣", label: "投递记录" },
    { id: "settings", icon: "⚙", label: "设置" },
  ];
  return (
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">R</span><div><strong>Resume-Agent</strong><small>RM-V2 · DeepSeek</small></div></div>
      <nav>{items.map((item) => <button key={item.id} className={active === item.id ? "active" : ""} onClick={() => onChange(item.id)}><span>{item.icon}</span>{item.label}</button>)}</nav>
      <div className="privacy"><span>LOCAL FIRST</span><p>真实资料保存在本机私人目录；DeepSeek 只识别未知字段类型。</p></div>
    </aside>
  );
}
