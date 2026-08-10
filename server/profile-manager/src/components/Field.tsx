import type { ReactNode } from "react";

export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={wide ? "field wide" : "field"}><span>{label}</span>{children}</label>;
}

export function SaveBar({ saving, message, onSave }: { saving: boolean; message: string; onSave: () => void }) {
  return (
    <div className="save-bar">
      <span className={message.startsWith("保存失败") ? "status error" : "status"}>{message}</span>
      <button className="primary" disabled={saving} onClick={onSave}>{saving ? "保存中…" : "保存并立即生效"}</button>
    </div>
  );
}
