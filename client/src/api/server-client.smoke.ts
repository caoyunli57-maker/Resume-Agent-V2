/**
 * server-client 真实链路 Smoke Test — Phase 1.8
 *
 * 增强:
 * - 输出 server URL / request 字段 / response 字段 / 耗时
 * - 保存 debug/smoke-result.json
 *
 * 运行: npx tsx src/api/server-client.smoke.ts
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { generateFillPlan } from "./server-client.js";
import { config } from "../config/config.js";
import type { FieldCandidate, PageScanResult, LocatorInfo, FrameInfo, SectionContext, GroupContext } from "../browser/page-parser.js";

// ═══════════════════════════════════════════
//  构造
// ═══════════════════════════════════════════

const FAKE_LOCATOR: LocatorInfo = {
  id: null, name: null, testId: null, ariaLabel: null,
  placeholder: "请输入姓名", label: "姓名",
  css: 'input[placeholder="请输入姓名"]',
  xpath: "/html/body/form/input[1]",
};

const FAKE_FRAME: FrameInfo = {
  isInFrame: false, frameUrl: null, frameName: null, frameIndex: 0,
};

const SECTION_BASIC: SectionContext = { title: "基本信息", index: 0 };
const FAKE_GROUP: GroupContext = { groupId: null, groupIndex: 0, groupTotal: 1 };

function buildSmokeField(overrides: Partial<FieldCandidate> = {}): FieldCandidate {
  return {
    elementId: "smoke-name-1",
    tag: "input",
    type: "text",
    label: "姓名",
    placeholder: "请输入姓名",
    name: null, id: null, ariaLabel: null, role: null,
    required: true,
    visible: true,
    disabled: false,
    readonly: false,
    nearbyText: null,
    options: null,
    controlHint: "text",
    locator: FAKE_LOCATOR,
    frame: FAKE_FRAME,
    section: SECTION_BASIC,
    group: FAKE_GROUP,
    formItem: null,
    ...overrides,
  };
}

function buildSmokeScanResult(fields: FieldCandidate[]): PageScanResult {
  return {
    timestamp: new Date().toISOString(),
    page: { url: "about:blank", title: "Smoke Test" },
    frames: [{
      frameIndex: 0,
      url: "about:blank",
      title: "Smoke Test",
      name: null,
      isMainFrame: true,
      fieldCount: fields.length,
      buttonCount: 0,
    }],
    formFields: fields,
    buttons: [],
    missingFields: [],
    totalFormItemCount: fields.length,
    locatorMap: {},
  };
}

// ═══════════════════════════════════════════
//  Main
// ═══════════════════════════════════════════

async function main(): Promise<void> {
  const BASE = config.server.baseUrl;
  const smokeStart = Date.now();

  console.log("═══════════════════════════════════════════");
  console.log("  server-client 真实链路 Smoke Test");
  console.log("═══════════════════════════════════════════\n");

  // ── 配置信息 ──
  console.log("── 配置 ──");
  console.log(`  server URL:   ${BASE}`);
  console.log(`  timeout:      ${config.server.timeout / 1000}s\n`);

  // ── Health Check ──
  console.log("── Health Check ──");
  const healthUrl = `${BASE}/health`;
  let healthOk = false;
  let healthBody = "";
  try {
    const hRes = await fetch(healthUrl, { signal: AbortSignal.timeout(10_000) });
    healthOk = hRes.ok;
    healthBody = await hRes.text().catch(() => "(无响应体)");
    console.log(`  status: ${hRes.status}${healthOk ? " OK" : ""}`);
    console.log(`  body:   ${healthBody.substring(0, 300)}`);
  } catch (err) {
    console.log(`  失败: ${(err as Error).message}`);
  }
  console.log(`  health: ${healthOk ? "✅ 可达" : "❌ 不可达"}\n`);

  // ── 构造请求 ──
  console.log("── 构造请求 ──");
  const field = buildSmokeField();
  const scanResult = buildSmokeScanResult([field]);
  console.log(`  elementId: ${field.elementId}`);
  console.log(`  label:     ${field.label}`);
  console.log(`  type:      ${field.type}`);
  console.log(`  context:   section:${field.section.title}; control:${field.controlHint}`);
  console.log(`  page URL:  ${scanResult.page.url}\n`);

  // ── 发送请求 ──
  console.log("── 发送请求 ──");
  const reqStart = new Date();
  console.log(`  开始: ${reqStart.toISOString()}`);

  let result;
  let error: Error | null = null;
  try {
    result = await generateFillPlan(scanResult);
  } catch (err) {
    error = err as Error;
  }

  const elapsed = Date.now() - smokeStart;

  // ── 响应报告 ──
  console.log(`\n── 响应 ──`);

  if (error) {
    console.log(`  成功: ❌ 否`);
    console.log(`  错误: ${error.message}`);
    console.log(`  耗时: ${(elapsed / 1000).toFixed(1)}s`);
    console.log(`  完整错误:`);
    console.log(`  ${error.stack ?? error}`);
  } else if (!result) {
    console.log(`  成功: ❌ 否`);
    console.log(`  返回: null/undefined`);
    console.log(`  耗时: ${(elapsed / 1000).toFixed(1)}s`);
  } else {
    console.log(`  成功: ✅ 是`);
    console.log(`  fillPlans 数量: ${result.fillPlans.length}\n`);

    for (const fp of result.fillPlans) {
      console.log(`  ────────────────────────────`);
      console.log(`  elementId:      ${fp.elementId}`);
      console.log(`  fieldLabel:     ${fp.fieldLabel}`);
      console.log(`  fieldType:      ${fp.fieldType}`);
      console.log(`  suggestedValue: "${fp.suggestedValue}"`);
      console.log(`  controlHint:    ${fp.controlHint}`);
      console.log(`  confidence:     ${fp.confidence ?? "N/A"}`);
      console.log(`  ────────────────────────────\n`);

      console.log("  快速验证:");
      const checks: Array<{ label: string; pass: boolean }> = [
        { label: "elementId == 'smoke-name-1'", pass: fp.elementId === "smoke-name-1" },
        { label: "fieldType 非空",               pass: fp.fieldType.length > 0 },
        { label: "suggestedValue 非空",          pass: fp.suggestedValue.length > 0 },
      ];
      for (const c of checks) {
        console.log(`    ${c.pass ? "✅" : "❌"} ${c.label}`);
      }
    }

    if (result.fillPlans.length === 0) {
      console.log("  ⚠️  服务端返回空数组");
    }
  }

  // ── 耗时 ──
  console.log(`\n── 耗时 ──`);
  console.log(`  总耗时:     ${(elapsed / 1000).toFixed(1)}s (${elapsed}ms)`);
  console.log(`  请求开始:   ${reqStart.toISOString()}`);
  console.log(`  请求结束:   ${new Date(smokeStart + elapsed).toISOString()}`);

  // ── 保存 smoke-result.json ──
  const smokeResult = {
    serverUrl: BASE,
    success: !error,
    elapsedMs: elapsed,
    requestStart: reqStart.toISOString(),
    healthOk,
    healthBody,
    requestField: {
      elementId: field.elementId,
      label: field.label,
      type: field.type,
      context: `section:${field.section.title}; control:${field.controlHint}`,
    },
    response: error
      ? { error: error.message }
      : {
          planCount: result!.fillPlans.length,
          plans: result!.fillPlans.map((fp) => ({
            elementId: fp.elementId,
            fieldType: fp.fieldType,
            valueLength: fp.suggestedValue.length,
            confidence: fp.confidence ?? null,
            controlHint: fp.controlHint,
          })),
        },
  };

  mkdirSync(join(config.debug.outputDir, "api"), { recursive: true });
  const smokePath = join(config.debug.outputDir, "smoke-result.json");
  writeFileSync(smokePath, JSON.stringify(smokeResult, null, 2), "utf-8");

  console.log(`  smoke result: ${smokePath}\n`);

  console.log("═══════════════════════════════════════════");
  console.log("  Smoke Test 结束");
  console.log("═══════════════════════════════════════════");

  process.exit(error ? 1 : 0);
}

main();
