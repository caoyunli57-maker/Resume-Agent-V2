/**
 * Phase 3 — 真实招聘页面 dryRun 验证
 *
 * 流程:
 *   Chrome (browser-data) → 招聘网站 → parsePage() → generateFillPlan(真实服务端)
 *   → executeFillPlan(dryRun=true) → 生成报告
 *
 * 安全:
 *   1. dryRun=true — 不修改任何 DOM
 *   2. 不点击任何按钮
 *   3. 报告脱敏 — 不保存姓名/电话/邮箱/证件号
 *   4. 可指定 URL 参数，或无参数时使用当前活跃页面
 *
 * 运行:
 *   # 使用当前活跃页面 (先手动导航到招聘页面)
 *   npx tsx src/e2e/recruitment-dryrun.e2e.ts
 *
 *   # 自动打开指定 URL
 *   npx tsx src/e2e/recruitment-dryrun.e2e.ts "https://wecruit.hotjob.cn/..."
 *
 * 环境变量:
 *   AGENT_SERVER_URL=http://你的IP:8001
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import * as readline from "node:readline";
import { launchBrowser, openPage, getActivePage, closeBrowser } from "../browser/browser-manager.js";
import { parsePage, type PageScanResult } from "../browser/page-parser.js";
import { detectLoginState } from "../browser/auth-detector.js";
import { generateFillPlan, type FillPlanEntry } from "../api/server-client.js";
import { executeFillPlan } from "../browser/fill/fill-executor.js";
import type { FillResult } from "../browser/fill/types.js";
import { config } from "../config/config.js";

// ═══════════════════════════════════════════════════════
//  脱敏
// ═══════════════════════════════════════════════════════

const PII_FIELD_TYPES = /(phone|mobile|email|name|id_card|id_number|证件|电话|手机|邮箱|姓名|身份证)/i;

/** 脱敏报告中的 FillPlan 条目 */
function sanitizePlan(entry: FillPlanEntry): Record<string, unknown> {
  const isPii = PII_FIELD_TYPES.test(entry.fieldType) || PII_FIELD_TYPES.test(entry.fieldLabel);
  return {
    elementId: entry.elementId,
    fieldType: isPii ? "[REDACTED]" : entry.fieldType,
    confidence: entry.confidence ?? null,
    valueLength: entry.suggestedValue.length,
    controlHint: entry.controlHint,
  };
}

/** 脱敏 FillResult */
function sanitizeResult(r: FillResult): Record<string, unknown> {
  const isPii = PII_FIELD_TYPES.test(r.fieldType) || PII_FIELD_TYPES.test(r.fieldLabel);
  return {
    elementId: r.elementId,
    fieldType: isPii ? "[REDACTED]" : r.fieldType,
    action: r.action,
    strategy: r.strategy,
    valueLength: r.valueLength,
    executed: r.executed,
    verified: r.verified,
    skipReason: r.skipReason ?? null,
  };
}

function waitForManualLogin(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question("请手动完成微信登录，进入简历页面后按 Enter 继续...", () => {
      rl.close();
      resolve();
    });
  });
}

function waitForResumePage(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question("请手动进入 resumeOperation.html 简历编辑页，确认字段出现后按 Enter 继续...", () => {
      rl.close();
      resolve();
    });
  });
}

// ═══════════════════════════════════════════════════════
//  Main
// ═══════════════════════════════════════════════════════

async function main(): Promise<void> {
  const e2eStart = Date.now();

  console.log("═══════════════════════════════════════════");
  console.log("  Phase 3: 真实招聘页面 DryRun 验证");
  console.log("═══════════════════════════════════════════\n");

  // ── 配置 ──
  const SERVER = config.server.baseUrl;
  console.log(`服务器: ${SERVER}`);
  console.log(`超时:   ${config.server.timeout / 1000}s`);
  console.log(`Profile: ${config.browser.userDataDir}\n`);

  // ── Health Check ──
  console.log("── 0. Health Check ──");
  let healthOk = false;
  try {
    const hRes = await fetch(`${SERVER}/health`, { signal: AbortSignal.timeout(10_000) });
    healthOk = hRes.ok;
    const hBody = await hRes.text();
    console.log(`  status: ${hRes.status} → ${hBody}`);
  } catch (err) {
    console.log(`  ❌ 不可达: ${(err as Error).message}`);
  }
  console.log(`  health: ${healthOk ? "✅" : "❌"}\n`);

  if (!healthOk) {
    console.log("⚠️  服务端不可达，将继续执行 Scanner (跳过 generateFillPlan)\n");
  }

  // ── 启动浏览器 ──
  console.log("── 1. 启动浏览器 ──");
  const ctx = await launchBrowser();

  // 尝试从命令行参数获取 URL，否则使用活跃页面
  const targetUrl = process.argv[2];

  let page: Awaited<ReturnType<typeof openPage>>;
  if (targetUrl) {
    console.log(`  目标 URL: ${targetUrl}`);
    page = await openPage(targetUrl);
    await page.waitForLoadState("domcontentloaded").catch(() => {});
  } else {
    console.log("  无 URL 参数，使用当前活跃页面...");
    try {
      page = await getActivePage();
      const currentUrl = page.url();
      if (currentUrl === "about:blank" || !currentUrl) {
        console.log("  当前页面为空，等待用户手动打开招聘网站。\n");
      }
      console.log(`  当前页面: ${currentUrl.substring(0, 100)}`);
    } catch {
      console.log("  无法获取页面，请传递 URL 参数。");
      await closeBrowser();
      process.exit(1);
    }
  }
  console.log("  ✅ 浏览器就绪\n");

  const loginState = await detectLoginState(page);
  if (!loginState.authenticated) {
    console.log(`  [auth] ${loginState.reason}`);
    await waitForManualLogin();
  }

  if (!page.url().includes("resumeOperation.html")) {
    await waitForResumePage();
    page = await getActivePage();
  }

  const readyLoginState = await detectLoginState(page);
  if (!readyLoginState.authenticated || !page.url().includes("resumeOperation.html")) {
    throw new Error(
      `页面未就绪: ${readyLoginState.reason}; expected resumeOperation.html`,
    );
  }

  let scanResult: PageScanResult | null = null;
  let fillPlanEntries: FillPlanEntry[] = [];
  let fillResults: FillResult[] = [];
  const errors: string[] = [];

  try {
    // ── Stage 2: Scanner ───────────────────
    console.log("── 2. Scanner (parsePage) ──");

    // React SPA (Ant Design) 需要额外渲染时间
    await page.waitForLoadState("networkidle").catch(() => {});
    await new Promise((r) => setTimeout(r, 3000));

    const currentUrl = page.url();
    console.log(`  URL:          ${currentUrl.substring(0, 120)}`);
    if (currentUrl.includes("login") || currentUrl.includes("passport")) {
      console.log("  ⚠️  可能已重定向到登录页 — browser-data session 可能已过期");
    }

    const tScan = Date.now();
    scanResult = await parsePage(page);
    const scanMs = Date.now() - tScan;

    console.log(`  URL:          ${scanResult.page.url.substring(0, 100)}...`);
    console.log(`  formFields:   ${scanResult.formFields.length}`);
    console.log(`  buttons:      ${scanResult.buttons.length}`);
    console.log(`  missingFields: ${scanResult.missingFields.length}`);
    console.log(`  locatorMap:   ${Object.keys(scanResult.locatorMap).length} entries`);
    console.log(`  耗时:         ${scanMs}ms`);

    // 类型分布
    const typeDist: Record<string, number> = {};
    const hintDist: Record<string, number> = {};
    for (const f of scanResult.formFields) {
      typeDist[f.type] = (typeDist[f.type] || 0) + 1;
      hintDist[f.controlHint] = (hintDist[f.controlHint] || 0) + 1;
    }
    console.log(`  type:         ${JSON.stringify(typeDist)}`);
    console.log(`  controlHint:  ${JSON.stringify(hintDist)}`);

    if (scanResult.formFields.length === 0) {
      errors.push("Scanner: 0 fields — page might not have loaded");
    }
    console.log("  ✅ Scanner 完成\n");

    // ── Stage 3: generateFillPlan ───────────
    console.log("── 3. generateFillPlan (真实服务端) ──");

    if (!healthOk) {
      console.log("  ⏭  跳过 (服务端不可达)\n");
    } else {
      const tServer = Date.now();
      try {
        const response = await generateFillPlan(scanResult);
        const serverMs = Date.now() - tServer;

        fillPlanEntries = response.fillPlans;
        console.log(`  success:  ${response.success}`);
        console.log(`  plans:    ${fillPlanEntries.length}`);
        console.log(`  耗时:     ${serverMs}ms`);

        if (fillPlanEntries.length === 0) {
          console.log("  ⚠️  服务端返回 0 条填写计划");
        }

        // 统计
        const withConf = fillPlanEntries.filter((e) => e.confidence !== undefined);
        const lowConf = fillPlanEntries.filter((e) => (e.confidence ?? 0) < 0.8);
        const unknown = fillPlanEntries.filter((e) => e.fieldType === "unknown" || !e.fieldType);
        const emptyVal = fillPlanEntries.filter((e) => !e.suggestedValue);

        console.log(`  confidence:  ${withConf.length} 有值`);
        console.log(`  lowConf (<0.8): ${lowConf.length}`);
        console.log(`  unknown:    ${unknown.length}`);
        console.log(`  emptyVal:   ${emptyVal.length}`);

        // 展示前 5 条统计，不输出任何建议值或简历正文
        console.log("\n  前 5 条 (仅元数据):");
        for (const entry of fillPlanEntries.slice(0, 5)) {
          console.log(
            `    ${entry.elementId}: ${entry.fieldType} ` +
            `(conf=${entry.confidence}, value.length=${entry.suggestedValue.length})`,
          );
        }

        console.log("  ✅ generateFillPlan 完成\n");
      } catch (err) {
        errors.push(`generateFillPlan: ${(err as Error).message}`);
        console.log(`  ❌ 失败: ${(err as Error).message}\n`);
      }
    }

    // ── Stage 4: executeFillPlan ────────────
    console.log("── 4. executeFillPlan (dryRun=true) ──");

    if (fillPlanEntries.length === 0) {
      console.log("  ⏭  跳过 (无 FillPlan)\n");
    } else {
      const tFill = Date.now();
      fillResults = await executeFillPlan(
        page,
        fillPlanEntries,
        scanResult!.locatorMap,
        { dryRun: true },
      );
      const fillMs = Date.now() - tFill;
      console.log();

      const fillAction = fillResults.filter((r) => r.action === "fill").length;
      const skipAction = fillResults.filter((r) => r.action === "skip").length;
      const executed = fillResults.filter((r) => r.executed).length;

      console.log(`  fill:       ${fillAction}`);
      console.log(`  skip:       ${skipAction}`);
      console.log(`  executed:   ${executed} (必须为 0)`);
      console.log(`  耗时:       ${fillMs}ms`);

      if (executed > 0) {
        errors.push(`SAFETY: ${executed} 条被实际执行!`);
      }

      // 按 skipReason 分组
      const reasonGroups: Record<string, number> = {};
      for (const r of fillResults) {
        const key = r.skipReason ?? "filled (dryRun)";
        reasonGroups[key] = (reasonGroups[key] || 0) + 1;
      }
      console.log("  skip 原因分布:");
      for (const [reason, count] of Object.entries(reasonGroups)) {
        console.log(`    ${count} × ${reason}`);
      }

      // 展示前 5 条
      console.log("\n  前 5 条结果:");
      for (const r of fillResults.slice(0, 5)) {
        const marker = r.action === "skip" ? "⏭" : "✅";
        console.log(`    ${marker} ${r.elementId}: ${r.strategy} v.len=${r.valueLength} — ${r.skipReason ?? "ok"}`);
      }

      console.log("\n  ✅ executeFillPlan 完成\n");
    }
  } finally {
    // pipeline 完成
  }

  // ═══════════════════════════════════════════
  //  Report
  // ═══════════════════════════════════════════
  const totalMs = Date.now() - e2eStart;

  const report = {
    timestamp: new Date().toISOString(),
    server: {
      url: SERVER,
      healthOk,
    },
    page: scanResult
      ? {
          url: scanResult.page.url,
          title: scanResult.page.title,
        }
      : null,
    scanner: scanResult
      ? {
          formFields: scanResult.formFields.length,
          buttons: scanResult.buttons.length,
          missingFields: scanResult.missingFields.length,
          totalFormItemCount: scanResult.totalFormItemCount,
          locatorMapSize: Object.keys(scanResult.locatorMap).length,
          typeDistribution: (() => {
            const d: Record<string, number> = {};
            for (const f of scanResult.formFields) d[f.type] = (d[f.type] || 0) + 1;
            return d;
          })(),
          controlHintDistribution: (() => {
            const d: Record<string, number> = {};
            for (const f of scanResult.formFields) d[f.controlHint] = (d[f.controlHint] || 0) + 1;
            return d;
          })(),
        }
      : null,
    generateFillPlan: {
      planCount: fillPlanEntries.length,
      unknownCount: fillPlanEntries.filter((e) => !e.fieldType || e.fieldType === "unknown").length,
      lowConfidenceCount: fillPlanEntries.filter((e) => (e.confidence ?? 0) < 0.8).length,
      emptyValueCount: fillPlanEntries.filter((e) => !e.suggestedValue).length,
      plans: fillPlanEntries.map(sanitizePlan),
    },
    executeFillPlan: {
      total: fillResults.length,
      fillCount: fillResults.filter((r) => r.action === "fill").length,
      skipCount: fillResults.filter((r) => r.action === "skip").length,
      dryRunCount: fillResults.filter((r) => r.skipReason === "dryRun mode").length,
      executedCount: fillResults.filter((r) => r.executed).length,
      results: fillResults.map(sanitizeResult),
    },
    safety: {
      executed: fillResults.filter((r) => r.executed).length,
      dryRunOnly: true,
      noButtonClick: true,
      noDomModification: fillResults.filter((r) => r.executed).length === 0,
    },
    durationMs: totalMs,
    errors,
  };

  const reportDir = join(config.debug.outputDir);
  mkdirSync(reportDir, { recursive: true });
  const reportPath = join(reportDir, "recruitment-e2e-report.json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf-8");

  // ── 终端汇总 ──
  console.log("═══════════════════════════════════════════");
  console.log("  验证报告");
  console.log("═══════════════════════════════════════════");
  console.log(`  Scanner:     ${scanResult?.formFields.length ?? 0} fields`);
  console.log(`  FillPlan:    ${fillPlanEntries.length} plans`);
  console.log(`  Fill Results: ${fillResults.length} results`);
  console.log(`  Executed:    ${fillResults.filter((r) => r.executed).length} (必须为 0)`);
  console.log(`  Duration:    ${(totalMs / 1000).toFixed(1)}s`);
  console.log(`  Errors:      ${errors.length}`);
  console.log(`  Report:      ${reportPath}`);

  // ── 关闭浏览器并退出 ──
  console.log(`\n[cleanup] 关闭浏览器...`);
  await closeBrowser();

  console.log("\n═══════════════════════════════════════════");
  if (errors.length === 0) {
    console.log("  Phase 3 验证通过 ✅");
    console.log("═══════════════════════════════════════════");
    process.exit(0);
  } else {
    console.log(`  Phase 3 验证完成 (${errors.length} 个问题)`);
    for (const e of errors) console.log(`    - ${e}`);
    console.log("═══════════════════════════════════════════");
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error("FATAL:", err);
  await closeBrowser();
  process.exit(1);
});
