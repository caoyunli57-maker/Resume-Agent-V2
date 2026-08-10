import { useEffect, useRef, useState } from "react";
import { Metric } from "../components/Metric";
import { StatusCard } from "../components/StatusCard";
import type { ClientLogEntry, ClientState, FillSummary, ServerHealth, TokenUsageSnapshot, WorkflowState } from "../types";

interface Props {
  health: ServerHealth | null;
  profilePercent: number;
  clientState: ClientState;
  workflowState: WorkflowState;
  summary: FillSummary;
  tokens: TokenUsageSnapshot;
  logs: ClientLogEntry[];
  busy: boolean;
  onProfile: () => void;
  onStart: () => void;
  onCommand: (command: string) => void;
  onStop: () => void;
}

export function Dashboard(props: Props) {
  const terminalRef = useRef<HTMLPreElement>(null);
  const [followLogs, setFollowLogs] = useState(true);
  const [stateStartedAt, setStateStartedAt] = useState(Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const running = props.clientState === "running";
  const serverReady = Boolean(props.health?.ready);
  const workflowLabels: Record<WorkflowState, string> = {
    ready: "等待扫描",
    scanning: "正在扫描",
    "waiting-login": "等待登录确认",
    planning: "正在生成填写计划",
    perceiving: "感知页面真实选项",
    deciding: "正在依据资料决策",
    "waiting-confirmation": "等待填写确认",
    filling: "正在填写",
    completed: "本轮填写已经结束",
  };
  const workflowStages = [
    { state: "scanning", label: "扫描页面" },
    { state: "planning", label: "生成计划" },
    { state: "perceiving", label: "读取选项" },
    { state: "deciding", label: "资料决策" },
    { state: "filling", label: "填写验证" },
  ] as const;
  const isCompleted = props.workflowState === "completed";
  const stageIndex = isCompleted
    ? workflowStages.length
    : workflowStages.findIndex((stage) => stage.state === props.workflowState);
  const isWorking = ["scanning", "planning", "perceiving", "deciding", "filling"].includes(props.workflowState);
  const workflowHelp = isCompleted
    ? "安全字段已填写并完成验证。请检查招聘页面；保存、下一步和最终提交仍由你操作。"
    : props.workflowState === "waiting-login"
      ? "请在 Chrome 完成登录，然后点击“登录完成，继续”。"
      : props.workflowState === "ready"
        ? "在 Chrome 打开招聘表单，然后点击“扫描当前页面”。"
        : "系统正在处理，请不要重复点击扫描；完成后会自动进入下一阶段。";

  useEffect(() => {
    setStateStartedAt(Date.now());
    setElapsedSeconds(0);
  }, [props.workflowState]);

  useEffect(() => {
    if (!isWorking) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - stateStartedAt) / 1_000));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [isWorking, stateStartedAt]);

  useEffect(() => {
    if (!followLogs) return;
    window.requestAnimationFrame(() => {
      const terminal = terminalRef.current;
      if (terminal) terminal.scrollTop = terminal.scrollHeight;
    });
  }, [props.logs.length, followLogs]);

  const jumpToLatest = () => {
    setFollowLogs(true);
    window.requestAnimationFrame(() => {
      const terminal = terminalRef.current;
      if (terminal) terminal.scrollTop = terminal.scrollHeight;
    });
  };
  return (
    <>
      <header className="page-header"><div><span className="eyebrow">DAILY APPLICATION WORKSPACE</span><h1>你好，准备开始今天的投递</h1><p>管理资料、启动 Chrome，并在同一个窗口完成安全确认。</p></div><span className="date-chip">人工提交模式</span></header>
      <section className="status-grid">
        <StatusCard title="DeepSeek API" status={serverReady ? "V2 Ready" : "配置未就绪"} tone={serverReady ? "good" : "warn"} detail={props.health?.model ?? props.health?.error ?? "正在检测"} icon="AI" />
        <StatusCard title="个人资料" status={`${props.profilePercent}% 完成`} tone={props.profilePercent >= 75 ? "good" : "warn"} detail="保存后立即热加载" icon="P" />
        <StatusCard title="填写助手" status={running ? "Browser Ready" : props.clientState === "error" ? "启动失败" : "待启动"} tone={running ? "good" : "muted"} detail="系统 Chrome · 持久化登录" icon="C" />
        <StatusCard title="本次 Tokens" status={`${props.tokens.session.totalTokens.toLocaleString("zh-CN")} tokens`} tone={props.tokens.session.requests > 0 ? "good" : "muted"} detail={`输入 ${props.tokens.session.promptTokens.toLocaleString("zh-CN")} · 输出 ${props.tokens.session.completionTokens.toLocaleString("zh-CN")}`} icon="T" />
      </section>
      {running && <section className={`workflow-banner workflow-banner-${props.workflowState}`} aria-live="polite">
        <div className="workflow-current"><span className={`workflow-number${isWorking ? " is-working" : ""}`}>{isCompleted ? "✓" : stageIndex >= 0 ? stageIndex + 1 : "●"}</span><div><span className="workflow-kicker">当前工作状态</span><strong>{workflowLabels[props.workflowState]}</strong><small>{workflowHelp}</small></div><span className="workflow-elapsed">{isWorking ? `已处理 ${elapsedSeconds} 秒` : isCompleted ? "本轮已完成" : props.workflowState === "waiting-confirmation" ? "需要你的操作" : "等待操作"}</span></div>
        <div className="workflow-progress" role="list" aria-label="填写流程进度">{workflowStages.map((stage, index) => <div role="listitem" key={stage.state} className={`workflow-progress-item ${index < stageIndex ? "complete" : index === stageIndex ? "active" : "upcoming"}`}><i>{index < stageIndex ? "✓" : index + 1}</i><span>{stage.label}</span></div>)}</div>
      </section>}
      <section className="hero-card">
        <div className="hero-copy"><span className="eyebrow light">DEEPSEEK · LOCAL PROFILE</span><h2>{running ? "填写助手正在运行" : "启动 V2 招聘表单填写"}</h2><p>{running ? "在 Chrome 完成人工登录并进入申请表单，然后点击扫描。系统会按本地资料条数自动补齐教育、项目和实习经历栏。" : "桌面端直接启动 DeepSeek V2 Client，不需要 Linux 或本地大模型；最终保存和提交仍由你操作。"}</p><div className="hero-actions"><button className="primary light-button" disabled={props.busy || !serverReady || running} onClick={props.onStart}>{running ? "助手已启动" : "启动 V2 助手"}</button><button className="secondary-dark" onClick={props.onProfile}>管理个人资料</button></div></div>
        <div className="workflow-steps"><div className="step done"><span>1</span><div><strong>本地资料就绪</strong><small>LocalProfileStore</small></div></div><div className={running ? "step done" : "step"}><span>2</span><div><strong>打开 Chrome</strong><small>人工登录</small></div></div><div className="step"><span>3</span><div><strong>扫描与规划</strong><small>Rules → DeepSeek</small></div></div><div className="step"><span>4</span><div><strong>填写与验证</strong><small>人工提交</small></div></div></div>
      </section>
      {running && <section className="control-panel"><div className="panel-title"><div><span className="eyebrow">ASSISTANT CONTROL</span><h2>填写控制台</h2></div><span className="running-pill"><i />{workflowLabels[props.workflowState]}</span></div><div className="command-row"><button className="primary" disabled={props.busy || !["ready", "completed"].includes(props.workflowState)} onClick={() => props.onCommand("scan")}>{isCompleted ? "开始下一轮扫描" : "扫描并自动填写当前页面"}</button><button disabled={props.busy || props.workflowState !== "waiting-login"} onClick={() => props.onCommand("continue")}>登录完成，继续</button><button className="danger" onClick={props.onStop}>停止助手</button></div><p className="safety-copy">扫描完成后会自动执行安全字段，不再要求二次确认。程序不会点击保存、下一步或最终提交。</p><div className="terminal"><div className="terminal-head"><span /><span /><span /><strong>Resume-Agent V2（自动跟随最新日志）</strong>{!followLogs && <button onClick={jumpToLatest}>↓ 跳至最新</button>}</div><pre ref={terminalRef} onScroll={(event) => { const node = event.currentTarget; setFollowLogs(node.scrollHeight - node.scrollTop - node.clientHeight < 24); }}>{props.logs.length ? props.logs.slice(-120).map((entry) => entry.text).join("") : "等待客户端输出…"}</pre></div></section>}
      <section className="token-panel"><div className="panel-title"><div><span className="eyebrow">DEEPSEEK USAGE</span><h2>Tokens 使用计量</h2></div><span className="timestamp">{props.tokens.lastRequest ? `最近请求 ${new Date(props.tokens.lastRequest.time).toLocaleString("zh-CN")}` : "尚未调用 API"}</span></div><div className="metrics token-metrics"><Metric value={props.tokens.session.promptTokens.toLocaleString("zh-CN")} label="本次输入 Tokens" /><Metric value={props.tokens.session.completionTokens.toLocaleString("zh-CN")} label="本次输出 Tokens" /><Metric value={props.tokens.session.totalTokens.toLocaleString("zh-CN")} label="本次合计" accent /><Metric value={props.tokens.session.requests} label="本次请求数" /><Metric value={props.tokens.cumulative.totalTokens.toLocaleString("zh-CN")} label="历史累计 Tokens" /></div></section>
      <section className="result-panel"><div className="panel-title"><div><span className="eyebrow">LATEST RESULT</span><h2>最近一次填写</h2></div><span className="timestamp">{props.summary.timestamp ? new Date(props.summary.timestamp).toLocaleString("zh-CN") : "暂无记录"}</span></div><div className="metrics"><Metric value={props.summary.fieldCount} label="扫描字段" /><Metric value={props.summary.planCount} label="FillPlan" /><Metric value={props.summary.verifySuccessCount} label="验证成功" accent /><Metric value={props.summary.skipCount} label="跳过" /><Metric value={`${(props.summary.duration / 1000).toFixed(1)}s`} label="耗时" /></div></section>
    </>
  );
}
