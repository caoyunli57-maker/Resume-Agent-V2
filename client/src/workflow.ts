/**
 * 安全填表工作流 — Phase 2
 *
 * 管线:
 *   PageScanResult
 *     → server-client.generateFillPlan()
 *     → 终端展示填写计划
 *     → 自动执行通过安全策略的字段
 *     → FillExecutor
 *
 * 安全:
 * - 不点击保存、下一步或最终提交
 * - 只执行通过安全策略的字段
 */

import type { Page } from "playwright";
import type { PageScanResult } from "./browser/page-parser.js";
import type { FillPlanEntry } from "./api/server-client.js";
import { generateFillPlan } from "./api/fill-plan-service.js";
import { executeFillPlan } from "./browser/fill/fill-executor.js";
import type { FillResult } from "./browser/fill/types.js";
import { detectLoginState } from "./browser/auth-detector.js";
import { canExecute } from "./browser/fill/fill-policy.js";
import { buildFinalDemoReport, saveFinalDemoReport } from "./report/final-demo-report.js";
import { repeatGroupHandler } from "./browser/fill/repeat-group-handler.js";
import { ApplicationManager, inferCompany } from "./application/application-manager.js";
import { perceiveChoiceOptions } from "./agent-loop/choice-perception.js";
import { decideAndApplyChoices } from "./agent-loop/choice-decision-client.js";

export async function waitForManualLoginIfNeeded(
  page: Page,
  waitForUserConfirmation: () => Promise<void>,
): Promise<void> {
  const loginState = await detectLoginState(page);

  if (loginState.authenticated) {
    return;
  }

  console.log("请手动完成微信登录，登录完成后继续");
  console.log(`[auth] ${loginState.reason}`);
  console.log("[desktop-state] waiting-login");
  await waitForUserConfirmation();
}

// ═══════════════════════════════════════════
//  展示
// ═══════════════════════════════════════════

function displayFillPlan(entries: FillPlanEntry[]): void {
  console.log("\n── 准备填写 ──────────────────────────\n");

  for (const entry of entries) {
    console.log(`  字段: ${entry.fieldLabel}`);
    console.log(`  类型: ${entry.fieldType}`);
    console.log(`  值:   ${entry.suggestedValue}`);
    if (entry.confidence !== undefined) {
      console.log(`  置信度: ${(entry.confidence * 100).toFixed(0)}%`);
    }
    console.log();
  }

  console.log("────────────────────────────────────────\n");
}

function displayExecutionSummary(entries: FillPlanEntry[]): number {
  const executableEntries = entries.filter((entry) => canExecute(entry).allowed);

  console.log("\n── 执行前摘要 ──\n");
  if (executableEntries.length === 0) {
    console.log("  没有符合安全策略的文本字段。\n");
    return 0;
  }

  console.log("  发现以下可安全填写字段:");
  for (const entry of executableEntries) {
    console.log(`  - ${entry.fieldLabel}`);
  }
  console.log(`\n  共 ${executableEntries.length} 项\n`);
  return executableEntries.length;
}

// ═══════════════════════════════════════════
//  确认
// ═══════════════════════════════════════════

// ═══════════════════════════════════════════
//  结果展示
// ═══════════════════════════════════════════

function displayFillResults(results: FillResult[]): void {
  console.log("\n── 填写结果 ──\n");

  for (const r of results) {
    const marker = r.action === "skip" ? "⏭" : r.verified ? "✅" : "⚠️";
    console.log(`  ${marker} [${r.elementId}] ${r.fieldLabel}`);
    console.log(`      fieldType: ${r.fieldType}`);
    if (r.skipReason) {
      console.log(`      skip: ${r.skipReason}`);
    } else {
      console.log(`      strategy: ${r.strategy}`);
      console.log(`      value.length: ${r.valueLength}`);
      console.log(`      verified: ${r.verified}`);
    }
    console.log();
  }

  const attempted = results.filter((r) => r.executed).length;
  const filled = results.filter((r) => r.executed && r.verified).length;
  const skipped = results.filter((r) => r.action === "skip").length;
  console.log(
    `  ${filled} verified, ${attempted} attempted, ` +
    `${skipped} skipped, ${results.length} total\n`,
  );
}

// ═══════════════════════════════════════════
//  主工作流
// ═══════════════════════════════════════════

export async function runSafeFillWorkflow(
  page: Page,
  result: PageScanResult,
): Promise<"ready" | "completed"> {
  const workflowStart = Date.now();
  if (result.formFields.length === 0) {
    console.log("[workflow] 无表单字段，跳过服务端请求。");
    return "ready";
  }

  // ── 1. 发送给 Agent Server ──────────────
  console.log("[workflow] 正在请求填写计划...\n");
  console.log("[desktop-state] planning");

  let fillPlanResponse;
  try {
    fillPlanResponse = await generateFillPlan(result);
  } catch (err) {
    console.error(`[workflow] 服务端请求失败: ${(err as Error).message}`);
    console.log("[workflow] 工作流中止 — 可稍后重试 scan。");
    return "ready";
  }

  if (fillPlanResponse.messages && fillPlanResponse.messages.length > 0) {
    for (const msg of fillPlanResponse.messages) {
      console.log(`[server] ${msg}`);
    }
  }

  const entries = fillPlanResponse.fillPlans;
  if (entries.length === 0) {
    console.log("[workflow] 服务端未返回任何填写计划。");
    return "ready";
  }

  const applicationManager = new ApplicationManager();
  const company = inferCompany(result.page.title, result.page.url);
  // A checkpoint only proves that a previous DOM once contained the value. A page
  // refresh can clear the form while retaining the same synthetic field ids, so
  // skipping those ids leaves visible fields empty. Re-fill idempotently and use
  // the checkpoint for reporting only.
  const pendingEntries = entries;

  // ── 2. 感知 → 决策（只读取并关闭下拉菜单，不写页面） ──
  console.log("[desktop-state] perceiving");
  console.log("[perception] 正在读取下拉框的真实选项...");
  let executionEntries = pendingEntries;
  try {
    const perceptions = await perceiveChoiceOptions(page, pendingEntries, result.locatorMap);
    const readyCount = perceptions.filter((item) => item.status === "ready").length;
    console.log("[desktop-state] deciding");
    const decisionRun = await decideAndApplyChoices(pendingEntries, perceptions);
    executionEntries = decisionRun.entries;
    console.log(
      `[decision] 已感知 ${readyCount}/${perceptions.length} 个选项控件；` +
      `已决策 ${decisionRun.selectedCount} 项（${decisionRun.source}）。`,
    );
    for (const perception of perceptions.filter((item) => item.status !== "ready")) {
      console.warn(
        `[perception] ${perception.fieldLabel}: ${perception.reason ?? perception.status}`,
      );
    }
  } catch (err) {
    // Text fields still proceed; choice fields retain the compatibility value.
    console.warn(`[decision] 选项感知/决策失败，使用兼容模式: ${(err as Error).message}`);
  }

  // ── 3. 展示经过决策的填写计划 ──────────
  displayFillPlan(executionEntries);
  const executableCount = displayExecutionSummary(executionEntries);

  if (executableCount === 0) {
    const report = buildFinalDemoReport(result, entries, [], Date.now() - workflowStart);
    console.log(`[workflow] 最终报告: ${saveFinalDemoReport(report)}`);
    const applicationReport = applicationManager.recordAttempt(
      company,
      result.page.url,
      entries,
      [],
    );
    console.log(`[workflow] 投递记录: ${applicationManager.reportPath} (${applicationReport.status})`);
    return "ready";
  }

  // ── 4. 自动执行真实安全字段填写 ──────────
  console.log(`[workflow] 计划已生成，自动执行 ${executableCount} 项安全字段...\n`);
  console.log("[desktop-state] filling");

  const repeatResult = await repeatGroupHandler.execute(
    page,
    result,
    executionEntries,
    { dryRun: false },
  );
  console.log(
    `[workflow] 重复区域: ${repeatResult.scannedGroupCount} groups, ` +
    `${repeatResult.addedInstances} added, ` +
    `${repeatResult.verifiedCount} verified`,
  );
  for (const error of repeatResult.errors) {
    console.warn(`[workflow] 重复区域跳过: ${error}`);
  }

  const seenElementIds = new Set<string>();
  const repeatExecutedIds = new Set(
    repeatResult.fillResults
      .filter((result) => result.executed && result.verified)
      .map((result) => result.elementId),
  );
  const fillPriority = (fieldType: string): number => {
    if (fieldType === "basic.identity_document_type") return 10;
    if (fieldType === "basic.phone_type") return 11;
    if (fieldType === "basic.identity_document_number") return 20;
    if (fieldType === "basic.phone") return 21;
    return 15;
  };
  const uniqueEntries = executionEntries.filter((entry) => {
    if (repeatExecutedIds.has(entry.elementId)) return false;
    if (seenElementIds.has(entry.elementId)) return false;
    seenElementIds.add(entry.elementId);
    return true;
  }).sort((left, right) => fillPriority(left.fieldType) - fillPriority(right.fieldType));
  const baseFillResults: FillResult[] = [];
  for (const entry of uniqueEntries) {
    const entryResults = await executeFillPlan(
      page,
      [entry],
      result.locatorMap,
      { dryRun: false },
    );
    baseFillResults.push(...entryResults);
    applicationManager.recordCheckpoint(result.page.url, entryResults);
  }
  applicationManager.recordCheckpoint(result.page.url, repeatResult.fillResults);
  const fillResults = [...baseFillResults, ...repeatResult.fillResults];

  displayFillResults(fillResults);

  const report = buildFinalDemoReport(
    result,
    entries,
    fillResults,
    Date.now() - workflowStart,
  );
  console.log(`[workflow] 最终报告: ${saveFinalDemoReport(report)}`);
  const applicationReport = applicationManager.recordAttempt(
    company,
    result.page.url,
    entries,
    fillResults,
  );
  console.log(
    `[workflow] 投递记录: ${applicationManager.reportPath} ` +
    `(${applicationReport.status}, checkpoint=${applicationManager.checkpointPath})`,
  );
  console.log("[workflow] 本轮填写已经结束，请检查页面结果后由你决定是否保存或提交。");
  return "completed";
}
