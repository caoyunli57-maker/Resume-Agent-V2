import { useEffect, useState } from "react";
import type { DesktopConfig } from "../types";

export function Settings({ config, onSave, onSelectClient, onOpenEnvironment }: { config: DesktopConfig | null; onSave: (config: DesktopConfig) => Promise<void>; onSelectClient: () => Promise<string | null>; onOpenEnvironment: () => Promise<string> }) {
  const [draft, setDraft] = useState<DesktopConfig | null>(config);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(config), [config]);
  if (!draft) return <div className="empty">正在加载配置…</div>;
  const save = async () => { setSaving(true); try { await onSave(draft); } finally { setSaving(false); } };
  return (
    <><header className="page-header"><div><span className="eyebrow">V2 CONFIGURATION</span><h1>设置</h1><p>DeepSeek Key 与真实资料都只从本机配置读取。</p></div></header><section className="settings-panel"><div className="setting-block"><div><h3>DeepSeek 与私人目录</h3><p>打开 client/.env 配置 API Key、资料目录、浏览器目录和调试目录。</p></div><button onClick={() => void onOpenEnvironment()}>打开 .env</button></div><div className="setting-block"><div><h3>RM-V2 Client 路径</h3><p>桌面端将启动这个目录中的 V2 Client。</p></div><div className="path-input"><input value={draft.clientPath} onChange={(event) => setDraft({ ...draft, clientPath: event.target.value })} placeholder="D:\\RM-V2\\client" /><button onClick={async () => { const path = await onSelectClient(); if (path) setDraft({ ...draft, clientPath: path }); }}>浏览</button></div></div><div className="setting-block"><div><h3>旧版 Server 地址</h3><p>仅切换到 legacy-server 时使用，DeepSeek 模式会忽略它。</p></div><input value={draft.serverUrl} onChange={(event) => setDraft({ ...draft, serverUrl: event.target.value })} placeholder="http://localhost:8001" /></div><div className="setting-block"><div><h3>Chrome</h3><p>使用系统 Google Chrome 与独立持久化 Profile。</p></div><input value="系统 Chrome（自动检测）" disabled /></div><div className="settings-footer"><span>保存后工作台会重新检查本地 V2 环境。</span><button className="primary" disabled={saving} onClick={save}>{saving ? "保存中…" : "保存配置"}</button></div></section></>
  );
}
