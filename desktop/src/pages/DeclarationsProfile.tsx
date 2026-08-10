import { useEffect, useState } from "react";
import type { ComplianceDeclarations } from "../types";

const CONFIRMED_DEFAULTS: ComplianceDeclarations = {
  has_relatives_or_close_contacts_at_employer: false,
  has_other_full_or_part_time_job: false,
  has_investment_or_profit_entity: false,
  has_relatives_or_close_contacts_at_competitor_or_customer: false,
  has_conflict_of_interest: false,
};

const ITEMS: Array<{ key: keyof Omit<ComplianceDeclarations, "confirmed_at">; label: string; help: string }> = [
  { key: "has_relatives_or_close_contacts_at_employer", label: "在应聘企业有亲属、亲友或其他密切关系人任职", help: "适用于“是否有亲友在本公司工作”等表述。" },
  { key: "has_other_full_or_part_time_job", label: "另有全职、兼职、咨询或其他劳动关系", help: "适用于“是否同时从事其他工作”等表述。" },
  { key: "has_investment_or_profit_entity", label: "持有投资、经营企业或参与营利性组织", help: "包括持股、出资、经营公司或其他获利实体。" },
  { key: "has_relatives_or_close_contacts_at_competitor_or_customer", label: "亲属或亲友在竞争方、客户、供应商或关联方任职", help: "适用于竞争关系、客户关系和关联利益关系问题。" },
  { key: "has_conflict_of_interest", label: "存在实际或潜在的利益冲突", help: "作为其他利益冲突问题的通用事实来源。" },
];

interface Props {
  value: ComplianceDeclarations | undefined;
  saving: boolean;
  onReload: () => Promise<void>;
  onSave: (value: ComplianceDeclarations) => Promise<void>;
}

export function DeclarationsProfile({ value, saving, onReload, onSave }: Props) {
  const [draft, setDraft] = useState<ComplianceDeclarations>(CONFIRMED_DEFAULTS);
  useEffect(() => setDraft({ ...CONFIRMED_DEFAULTS, ...(value ?? {}) }), [value]);

  const update = (key: keyof Omit<ComplianceDeclarations, "confirmed_at">, raw: string) => {
    const next = raw === "" ? null : raw === "true";
    setDraft((current) => ({ ...current, [key]: next }));
  };

  return <>
    <header className="page-header"><div><span className="eyebrow">COMPLIANCE SOURCE</span><h1>通用合规声明</h1><p>这些事实跨企业复用；系统只匹配页面问题并选择页面真实的“是/否”选项，不让大模型猜答案。</p></div><button className="date-chip" onClick={() => void onReload()}>重新加载</button></header>
    <section className="profile-panel">
      <div className="declaration-note"><strong>招聘渠道不属于固定声明</strong><span>“从何处了解校招信息”必须按本次真实来源填写，系统不会自动猜测。</span></div>
      <div className="profile-section"><h2>已确认的长期事实</h2><div className="declaration-list">
        {ITEMS.map((item) => <label className="declaration-row" key={item.key}><div><strong>{item.label}</strong><small>{item.help}</small></div><select value={draft[item.key] === null ? "" : String(draft[item.key])} onChange={(event) => update(item.key, event.target.value)}><option value="">未确认</option><option value="false">否</option><option value="true">是</option></select></label>)}
      </div></div>
      <div className="profile-actions"><span>如情况发生变化，请先在这里更新；未确认的项目绝不会自动填写。</span><button className="primary" disabled={saving} onClick={() => void onSave({ ...draft, confirmed_at: new Date().toISOString().slice(0, 10) })}>{saving ? "保存中…" : "保存并立即生效"}</button></div>
    </section>
  </>;
}
