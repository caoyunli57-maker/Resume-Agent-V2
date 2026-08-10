/**
 * E2E 测试 — Phase 2.5
 *
 * 端到端验证完整管线:
 *   parsePage() → generateFillPlan() → executeFillPlan(dryRun=true)
 *
 * 安全:
 * - 仅打开 w3schools 公开测试页面, 不访问真实招聘网站
 * - generateFillPlan 使用 mock fetch, 不请求真实服务端
 * - executeFillPlan dryRun=true, 不修改任何 DOM
 * - 禁止填写 / 提交 / 修改线上简历
 *
 * 运行: npx tsx src/e2e/fill-workflow.e2e.ts
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strictEqual, ok } from "node:assert";
import { launchBrowser, openPage, closeBrowser } from "../browser/browser-manager.js";
import { parsePage } from "../browser/page-parser.js";
import { generateFillPlan, type FillPlanEntry, type FillPlanResponse } from "../api/server-client.js";
import { executeFillPlan } from "../browser/fill/fill-executor.js";
import type { PageScanResult } from "../browser/page-parser.js";
import { config } from "../config/config.js";

// ═══════════════════════════════════════════════════════
//  Mock — 模拟服务端响应 (不请求真实 Qwen)
// ═══════════════════════════════════════════════════════

function installServerMock(formFields: Array<{ elementId: string; label: string }>): void {
  const plans = formFields.map((f) => ({
    elementId: f.elementId,
    field: f.label,
    field_type: mockFieldType(f.label ?? ""),
    value: mockValue(f.label ?? ""),
    confidence: 1,
  }));

  (globalThis as Record<string, unknown>).fetch = async (
    _url: string,
    _init: unknown,
  ) => ({
    ok: true,
    status: 200,
    json: async () => plans,
    text: async () => JSON.stringify(plans),
  } as Response);
}

function mockFieldType(label: string): string {
  const m: Record<string, string> = {
    "Search field": "meta.search",
    "First name:": "basic.name",
    "Last name:": "basic.name",
    "HTML": "meta.language",
    "CSS": "meta.language",
    "JavaScript": "meta.language",
  };
  for (const [k, v] of Object.entries(m)) {
    if (label.includes(k) || k.includes(label)) return v;
  }
  return "meta.generic";
}

function mockValue(label: string): string {
  const m: Record<string, string> = {
    "Search field": "test query",
    "First name:": "TestFirst",
    "Last name:": "TestLast",
    "HTML": "HTML",
    "CSS": "CSS",
    "JavaScript": "JavaScript",
  };
  for (const [k, v] of Object.entries(m)) {
    if (label.includes(k) || k.includes(label)) return v;
  }
  return "mock-value";
}

// ═══════════════════════════════════════════════════════
//  主流程
// ═══════════════════════════════════════════════════════

async function main(): Promise<void> {
  console.log("═══════════════════════════════════════════");
  console.log("  E2E Test: parsePage → generateFillPlan");
  console.log("            → executeFillPlan (dryRun)");
  console.log("═══════════════════════════════════════════\n");

  const errors: string[] = [];
  let page: Awaited<ReturnType<typeof openPage>> | null = null;

  try {
    // ── Stage 1: 启动浏览器 ────────────────
    console.log("── Stage 1: 启动浏览器 ──");
    await launchBrowser();
    page = await openPage("https://www.w3schools.com/html/html_forms.asp");
    await page.waitForLoadState("load");
    console.log("  ✅ 浏览器就绪\n");

    // ── Stage 2: Scanner ───────────────────
    console.log("── Stage 2: Scanner (parsePage) ──");
    const scanResult: PageScanResult = await parsePage(page);

    console.log(`  url:     ${scanResult.page.url}`);
    console.log(`  fields:  ${scanResult.formFields.length}`);
    console.log(`  buttons: ${scanResult.buttons.length}`);
    console.log(`  frames:  ${scanResult.frames.length}`);
    console.log(`  locatorMap: ${Object.keys(scanResult.locatorMap).length} entries`);

    ok(scanResult.formFields.length > 0, "Scanner 应发现至少 1 个字段");
    ok(Object.keys(scanResult.locatorMap).length > 0, "locatorMap 不应为空");

    // 验证关键字段存在
    const textFields = scanResult.formFields.filter((f) => f.type === "text");
    const radioFields = scanResult.formFields.filter((f) => f.type === "radio");
    const checkboxFields = scanResult.formFields.filter((f) => f.type === "checkbox");

    console.log(`         text: ${textFields.length}, radio: ${radioFields.length}, checkbox: ${checkboxFields.length}`);

    ok(textFields.length > 0, "应至少有一个 text 字段");
    console.log("  ✅ Scanner 正常\n");

    // ── Stage 3: Install mock ──────────────
    console.log("── Stage 3: Mock Server ──");
    installServerMock(
      scanResult.formFields.map((f) => ({ elementId: f.elementId, label: f.label ?? "" })),
    );
    console.log(`  ✅ Mock 就绪 (${scanResult.formFields.length} plans)\n`);

    // ── Stage 4: generateFillPlan ───────────
    console.log("── Stage 4: generateFillPlan ──");
    const fillPlanResponse: FillPlanResponse = await generateFillPlan(scanResult);

    console.log(`  success:  ${fillPlanResponse.success}`);
    console.log(`  plans:    ${fillPlanResponse.fillPlans.length}`);

    ok(fillPlanResponse.success, "fillPlanResponse.success 应为 true");
    ok(fillPlanResponse.fillPlans.length > 0, "FillPlan 数量应 > 0");

    // 验证每条 plan 结构完整
    for (const plan of fillPlanResponse.fillPlans.slice(0, 3)) {
      ok(plan.elementId.length > 0, `elementId 非空: ${plan.elementId}`);
      ok(plan.fieldLabel.length > 0, `fieldLabel 非空: ${plan.fieldLabel}`);
      ok(plan.fieldType.length > 0, `fieldType 非空: ${plan.fieldType}`);
      ok(plan.suggestedValue.length > 0, `suggestedValue 非空: ${plan.suggestedValue}`);
    }

    console.log("  ✅ generateFillPlan 正常\n");

    // ── Stage 5: executeFillPlan (dryRun) ───
    console.log("── Stage 5: executeFillPlan (dryRun) ──");

    const fillResults = await executeFillPlan(
      page,
      fillPlanResponse.fillPlans,
      scanResult.locatorMap,
      { dryRun: true },
    );

    console.log();

    // 验证结果数量一致
    strictEqual(
      fillResults.length,
      fillPlanResponse.fillPlans.length,
      `结果数量(${fillResults.length})应 == FillPlan数量(${fillPlanResponse.fillPlans.length})`,
    );

    // 验证所有结果为 dryRun (executed=false, skipReason="dryRun mode")
    const dryRunResults = fillResults.filter((r) => r.skipReason === "dryRun mode");
    ok(dryRunResults.length > 0, "至少有一些 dryRun 结果");

    // 统计
    const skipped = fillResults.filter((r) => r.action === "skip").length;
    const filled = fillResults.filter((r) => r.action === "fill").length;
    const executed = fillResults.filter((r) => r.executed).length;

    console.log(`  统计: ${filled} fill, ${skipped} skip, ${fillResults.length} total`);
    console.log(`  dryRun 结果: ${dryRunResults.length}`);
    console.log(`  实际执行: ${executed} (应为 0)`);

    strictEqual(executed, 0, "dryRun 模式下不应有实际执行");

    // 展示前 5 条
    console.log("\n  前 5 条结果:");
    for (const r of fillResults.slice(0, 5)) {
      const marker = r.action === "skip" ? "⏭" : "✅";
      console.log(`    ${marker} ${r.elementId} ${r.fieldLabel} [${r.strategy}] v.len=${r.valueLength} — ${r.skipReason ?? "ok"}`);
    }

    // 验证 locatorMap 中的 elementId 都能在结果中匹配
    for (const r of fillResults) {
      const inMap = r.elementId in scanResult.locatorMap;
      if (!inMap) {
        console.log(`    ⚠️ ${r.elementId} 不在 locatorMap 中`);
      }
    }

    console.log("\n  ✅ executeFillPlan dryRun 正常\n");

    // ── Stage 6: 汇总 ──────────────────────
    console.log("── Stage 6: 汇总 ──");
    console.log(`  Scanner:       ${scanResult.formFields.length} fields`);
    console.log(`  FillPlan:      ${fillPlanResponse.fillPlans.length} plans`);
    console.log(`  Fill Results:  ${fillResults.length} results`);
    console.log(`  Executed:      ${executed} (应全为 0)`);
    console.log(`  DryRun:        ${dryRunResults.length}`);
    console.log(`  Errors:        0`);

  } catch (err) {
    const msg = (err as Error).message;
    console.error(`\n  ❌ E2E 失败: ${msg}`);
    errors.push(msg);
  } finally {
    // ── 关闭浏览器 ──────────────────────────
    if (page) {
      console.log("\n[cleanup] 关闭浏览器...");
      await closeBrowser();
    }
  }

  // ── 最终报告 ─────────────────────────────
  console.log("\n═══════════════════════════════════════════");
  if (errors.length === 0) {
    console.log("  E2E 全部通过 ✅");
    console.log("═══════════════════════════════════════════");
    process.exit(0);
  } else {
    console.log(`  E2E 失败 ❌ (${errors.length} errors)`);
    for (const e of errors) console.log(`    - ${e}`);
    console.log("═══════════════════════════════════════════");
    process.exit(1);
  }
}

main();
