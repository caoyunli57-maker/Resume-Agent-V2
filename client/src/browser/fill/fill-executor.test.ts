/**
 * fill-executor 单元测试 — Phase 2
 *
 * 验证:
 * - checkSkip: 空值/低置信度/unknown fieldType/不支持 controlHint
 * - executeFillPlan: dryRun 不修改页面 / skip 逻辑
 * - resolveLocator: 策略优先级
 *
 * 运行: npx tsx src/browser/fill/fill-executor.test.ts
 */

import { strictEqual, ok } from "node:assert";
import { checkSkip } from "./types.js";
import { executeFillPlan } from "./fill-executor.js";
import type { FillPlanEntry } from "../../api/server-client.js";
import type { LocatorInfo } from "../page-parser.js";
import type { Page } from "playwright";

// ═══════════════════════════════════════════════════════
//  测试数据
// ═══════════════════════════════════════════════════════

function makeEntry(overrides: Partial<FillPlanEntry> = {}): FillPlanEntry {
  return {
    elementId: "field-1",
    fieldLabel: "姓名",
    fieldType: "basic.name",
    suggestedValue: "测试值",
    controlHint: "text",
    confidence: 1,
    ...overrides,
  };
}

function makeLocatorMap(): Record<string, LocatorInfo> {
  return {
    "field-1": {
      id: "name-input",
      name: "username",
      testId: null,
      ariaLabel: null,
      placeholder: "请输入姓名",
      label: "姓名",
      css: 'input#name-input',
      xpath: '//*[@id="name-input"]',
    },
  };
}

// ═══════════════════════════════════════════════════════
//  Test 1: checkSkip — 不跳过正常 entry
// ═══════════════════════════════════════════════════════

function testCheckSkipNormal(): boolean {
  console.log("── Test 1: checkSkip 正常 entry ──");

  const entry = makeEntry();
  const reason = checkSkip(entry);
  strictEqual(reason, null, "正常 entry 不应被跳过");

  console.log("  ✅ 正常 entry 不跳过\n");
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 2: checkSkip — 空 value
// ═══════════════════════════════════════════════════════

function testCheckSkipEmptyValue(): boolean {
  console.log("── Test 2: checkSkip 空 value ──");

  const entry = makeEntry({ suggestedValue: "" });
  const reason = checkSkip(entry);
  ok(reason !== null, "空 value 应被跳过");
  ok(reason!.includes("empty"), `原因应含 "empty": ${reason}`);

  console.log(`  ✅ 跳过: ${reason}\n`);
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 3: checkSkip — 低置信度
// ═══════════════════════════════════════════════════════

function testCheckSkipLowConfidence(): boolean {
  console.log("── Test 3: checkSkip 低置信度 ──");

  const entry = makeEntry({ confidence: 0.5 });
  const reason = checkSkip(entry);
  ok(reason !== null, "低置信度应被跳过");
  ok(reason!.includes("confidence"), `原因应含 "confidence": ${reason}`);

  console.log(`  ✅ 跳过: ${reason}\n`);
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 4: checkSkip — unknown fieldType
// ═══════════════════════════════════════════════════════

function testCheckSkipUnknownFieldType(): boolean {
  console.log("── Test 4: checkSkip unknown fieldType ──");

  const entry = makeEntry({ fieldType: "unknown", confidence: 1, suggestedValue: "x" });
  const reason = checkSkip(entry);
  ok(reason !== null, "unknown fieldType 应被跳过");
  ok(reason!.includes("fieldType"), `原因应含 "fieldType": ${reason}`);

  console.log(`  ✅ 跳过: ${reason}\n`);
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 5: checkSkip — 不支持 controlHint
// ═══════════════════════════════════════════════════════

function testCheckSkipUnsupportedHint(): boolean {
  console.log("── Test 5: checkSkip 不支持 controlHint ──");

  const entry = makeEntry({ controlHint: "checkbox", confidence: 1, suggestedValue: "x" });
  const reason = checkSkip(entry);
  ok(reason !== null, "checkbox 应被跳过");
  ok(reason!.includes("controlHint"), `原因应含 "controlHint": ${reason}`);

  console.log(`  ✅ 跳过: ${reason}\n`);
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 6: executeFillPlan dryRun — 不写页面
// ═══════════════════════════════════════════════════════

async function testDryRunNoPageModification(): Promise<boolean> {
  console.log("── Test 6: dryRun 不修改页面 ──");

  const entries = [makeEntry()];
  const locatorMap = makeLocatorMap();

  // page=null → dryRun only
  const results = await executeFillPlan(null, entries, locatorMap, { dryRun: true });

  strictEqual(results.length, 1);
  strictEqual(results[0].executed, false, "dryRun 不应执行真实填写");
  strictEqual(results[0].verified, false, "dryRun 不应标记为已验证");
  strictEqual(results[0].action, "fill", "dryRun 应标记 action=fill");
  ok(results[0].skipReason!.includes("dryRun"), `原因应含 "dryRun": ${results[0].skipReason}`);

  console.log("  ✅ dryRun 模式: action=fill, executed=false\n");
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 7: executeFillPlan — 混合 skip + fill
// ═══════════════════════════════════════════════════════

async function testMixedSkipAndFill(): Promise<boolean> {
  console.log("── Test 7: 混合 skip + fill ──");

  const entries: FillPlanEntry[] = [
    makeEntry({ elementId: "field-1", suggestedValue: "" }),           // skip: empty
    makeEntry({ elementId: "field-2", confidence: 0.6 }),              // skip: low confidence
    makeEntry({ elementId: "field-3", fieldType: "basic.name" }),      // skip: not in locatorMap
    makeEntry({ elementId: "field-4", controlHint: "checkbox" }),      // skip: unsupported
    makeEntry({ elementId: "field-5", fieldType: "basic.phone" }),    // skip: no locator
  ];

  const locatorMap: Record<string, LocatorInfo> = {
    "field-1": { id: null, name: null, testId: null, ariaLabel: null, placeholder: null, label: null, css: null, xpath: null },
    "field-2": { id: "id2", name: null, testId: null, ariaLabel: null, placeholder: null, label: null, css: null, xpath: null },
    "field-4": { id: "id4", name: null, testId: null, ariaLabel: null, placeholder: null, label: null, css: null, xpath: null },
    "field-5": { id: "id5", name: null, testId: null, ariaLabel: null, placeholder: null, label: null, css: null, xpath: null },
  };

  const results = await executeFillPlan(null, entries, locatorMap, { dryRun: true });

  strictEqual(results.length, 5);
  const skipped = results.filter((r) => r.action === "skip");
  ok(skipped.length >= 3, `跳过的应至少 3 条: ${skipped.length}`);

  for (const r of skipped) {
    ok(r.skipReason !== undefined, `${r.elementId} 应有 skipReason`);
  }

  console.log(`  ✅ 5 entries: ${skipped.length} skipped`);
  for (const r of results) {
    console.log(`     ${r.elementId}: ${r.action} — ${r.skipReason ?? "fill"}`);
  }
  console.log();
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 9: 真实 fill 后验证 DOM value
// ═══════════════════════════════════════════════════════

async function testRealFillVerification(): Promise<boolean> {
  console.log("── Test 9: 真实 fill 后验证 DOM value ──");

  let actual = "";
  const locator = {
    count: async () => 1,
    fill: async (value: string) => { actual = value; },
    evaluate: async () => ({
      tagName: "input",
      inputType: "text",
      actual,
    }),
  };
  const page = {
    getByLabel: () => locator,
    waitForTimeout: async () => {},
  } as unknown as Page;
  const locatorMap: Record<string, LocatorInfo> = {
    "field-1": {
      id: null,
      name: null,
      testId: null,
      ariaLabel: null,
      placeholder: null,
      label: "姓名",
      css: null,
      xpath: null,
    },
  };

  const results = await executeFillPlan(
    page,
    [makeEntry({ suggestedValue: "验证值" })],
    locatorMap,
    { dryRun: false },
  );

  strictEqual(results[0].executed, true);
  strictEqual(results[0].verified, true);
  strictEqual(actual, "验证值");
  console.log("  ✅ fill 后 DOM value 与期望值一致\n");
  return true;
}

async function testRealFillVerificationMismatch(): Promise<boolean> {
  console.log("── Test 10: fill 后 DOM value 不一致 ──");

  const locator = {
    count: async () => 1,
    fill: async () => {},
    evaluate: async () => ({
      tagName: "textarea",
      inputType: "textarea",
      actual: "页面回退值",
    }),
  };
  const page = {
    getByLabel: () => locator,
    waitForTimeout: async () => {},
  } as unknown as Page;
  const locatorMap: Record<string, LocatorInfo> = {
    "field-1": {
      id: null,
      name: null,
      testId: null,
      ariaLabel: null,
      placeholder: null,
      label: "专业描述",
      css: null,
      xpath: null,
    },
  };

  const results = await executeFillPlan(
    page,
    [makeEntry({ controlHint: "textarea", suggestedValue: "期望值" })],
    locatorMap,
    { dryRun: false },
  );

  strictEqual(results[0].executed, true, "fill 已实际调用");
  strictEqual(results[0].verified, false, "DOM value 不一致应验证失败");
  console.log("  ✅ fill 已执行，但验证结果正确标记为 false\n");
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 8: checkSkip — 置信度边界值 0.8
// ═══════════════════════════════════════════════════════

function testCheckSkipConfidenceBoundary(): boolean {
  console.log("── Test 8: 置信度边界值 0.8 ──");

  {
    const entry = makeEntry({ confidence: 0.8, suggestedValue: "x" });
    const reason = checkSkip(entry);
    strictEqual(reason, null, "confidence=0.8 不应跳过 (≥)");
  }
  {
    const entry = makeEntry({ confidence: 0.79, suggestedValue: "x" });
    const reason = checkSkip(entry);
    ok(reason !== null, "confidence=0.79 应跳过 (<)");
  }

  console.log("  ✅ 0.8 不跳过, 0.79 跳过\n");
  return true;
}

// ═══════════════════════════════════════════════════════
//  Main
// ═══════════════════════════════════════════════════════

async function main(): Promise<void> {
  console.log("fill-executor 单元测试\n");

  const syncTests = [
    testCheckSkipNormal,
    testCheckSkipEmptyValue,
    testCheckSkipLowConfidence,
    testCheckSkipUnknownFieldType,
    testCheckSkipUnsupportedHint,
    testCheckSkipConfidenceBoundary,
  ];

  const asyncTests = [
    testDryRunNoPageModification,
    testMixedSkipAndFill,
    testRealFillVerification,
    testRealFillVerificationMismatch,
  ];

  let passed = 0;
  let failed = 0;

  for (const test of syncTests) {
    try {
      if (test()) passed++;
      else failed++;
    } catch (err) {
      console.log(`  💥 ${(err as Error).message}\n`);
      failed++;
    }
  }

  for (const test of asyncTests) {
    try {
      if (await test()) passed++;
      else failed++;
    } catch (err) {
      console.log(`  💥 ${(err as Error).message}\n`);
      failed++;
    }
  }

  console.log(`────────`);
  console.log(`${passed} passed, ${failed} failed, ${syncTests.length + asyncTests.length} total`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
