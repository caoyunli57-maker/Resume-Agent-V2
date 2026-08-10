import type { ReactNode } from "react";

export function StatusCard({ title, status, tone, detail, icon }: { title: string; status: string; tone: "good" | "warn" | "muted"; detail: string; icon: ReactNode }) {
  return (
    <article className="status-card">
      <div className={`status-icon ${tone}`}>{icon}</div>
      <div><span className="card-label">{title}</span><strong>{status}</strong><small>{detail}</small></div>
      <i className={`status-dot ${tone}`} />
    </article>
  );
}
