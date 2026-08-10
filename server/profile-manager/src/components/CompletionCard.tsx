import type { ProfileData } from "../types";

interface Props {
  data: ProfileData | null;
}

export function CompletionCard({ data }: Props) {
  const checks = [
    { label: "基础信息", complete: Boolean(data?.basic.name && data.basic.phone && data.basic.email) },
    { label: "教育经历", complete: Boolean(data?.education.education.length) },
    { label: "项目经历", complete: Boolean(data?.projects.projects.length) },
    { label: "技能", complete: Boolean(data?.skills.skills.length) },
  ];
  const percent = Math.round((checks.filter((item) => item.complete).length / checks.length) * 100);

  return (
    <section className="completion-card">
      <div className="completion-head">
        <div>
          <span className="eyebrow">资料完成度</span>
          <strong>{percent}%</strong>
        </div>
        <span className="completion-copy">资料越完整，自动填写覆盖越高</span>
      </div>
      <div className="progress"><span style={{ width: `${percent}%` }} /></div>
      <div className="completion-grid">
        {checks.map((item) => (
          <div className={item.complete ? "check done" : "check"} key={item.label}>
            <span>{item.complete ? "✓" : "○"}</span>{item.label}
          </div>
        ))}
      </div>
    </section>
  );
}
