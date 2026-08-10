import type { ApplicationRecord } from "../types";

const labels = { draft: "草稿", filling: "填写中", completed: "已完成", submitted: "已投递" };

export function Applications({ records }: { records: ApplicationRecord[] }) {
  return (
    <><header className="page-header"><div><span className="eyebrow">APPLICATION HISTORY</span><h1>投递记录</h1><p>记录来自现有 ApplicationManager；“已投递”只能由人工标记。</p></div></header><section className="table-panel">{records.length === 0 ? <div className="empty"><strong>还没有投递记录</strong><span>完成一次填写后，记录会自动显示在这里。</span></div> : <table><thead><tr><th>公司 / 页面</th><th>状态</th><th>时间</th><th>计划</th><th>完成</th><th>失败</th></tr></thead><tbody>{[...records].reverse().map((record, index) => <tr key={`${record.time}-${index}`}><td><strong>{record.company}</strong><small>{record.url}</small></td><td><span className={`badge ${record.status}`}>{labels[record.status]}</span></td><td>{new Date(record.time).toLocaleString("zh-CN")}</td><td>{record.result.planCount}</td><td>{record.result.verifiedCount}</td><td>{record.result.failedCount}</td></tr>)}</tbody></table>}</section></>
  );
}
