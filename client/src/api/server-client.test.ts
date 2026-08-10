/**
 * server-client 接口转换测试
 *
 * 验证:
 * 1. toServerField: null → "" 映射, 无 options, 无 locator
 * 2. fromServerItem: snake_case → camelCase, value→String, elementId 缺失→throw
 * 3. 完整 generateFillPlan 调用 + mock fetch
 *
 * 运行: npx tsx src/api/server-client.test.ts
 */

import { strictEqual, ok } from "node:assert";
import { addDeterministicChoicePlans, addProfileBackedPlans, generateFillPlan } from "./server-client.js";
import type { FieldCandidate, PageScanResult } from "../browser/page-parser.js";

// ═══════════════════════════════════════════════════════
//  Mock fetch
// ═══════════════════════════════════════════════════════

let capturedUrl = "";
let capturedBody: unknown = null;
let mockResponse: { status: number; body: unknown } = { status: 200, body: [] };

function installFetchMock(): void {
  (globalThis as Record<string, unknown>).fetch = async (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ) => {
    capturedUrl = url;
    capturedBody = JSON.parse(init.body);
    return {
      ok: mockResponse.status >= 200 && mockResponse.status < 300,
      status: mockResponse.status,
      json: async () => mockResponse.body,
      text: async () =>
        typeof mockResponse.body === "string"
          ? mockResponse.body
          : JSON.stringify(mockResponse.body),
    } as Response;
  };
}

// ═══════════════════════════════════════════════════════
//  构造测试数据
// ═══════════════════════════════════════════════════════

function makeField(overrides: Partial<FieldCandidate> = {}): FieldCandidate {
  return {
    elementId: "field-1",
    tag: "input",
    type: "text",
    label: "姓名",
    placeholder: "请输入姓名",
    name: "username",
    id: null,
    ariaLabel: null,
    role: null,
    required: true,
    visible: true,
    disabled: false,
    readonly: false,
    nearbyText: null,
    options: null,
    controlHint: "text",
    locator: {
      id: null,
      name: "username",
      testId: null,
      ariaLabel: null,
      placeholder: "请输入姓名",
      label: "姓名",
      css: 'input[placeholder="请输入姓名"]',
      xpath: "/html/body/div[2]/form/div[1]/input[1]",
    },
    frame: { isInFrame: false, frameUrl: null, frameName: null, frameIndex: 0 },
    section: { title: "基本信息", index: 0 },
    group: { groupId: null, groupIndex: 0, groupTotal: 1 },
    formItem: null,
    ...overrides,
  };
}

function makeScanResult(fields: FieldCandidate[]): PageScanResult {
  return {
    timestamp: new Date().toISOString(),
    page: { url: "https://example.com/resume", title: "测试页面" },
    frames: [{ frameIndex: 0, url: "https://example.com/resume", title: "测试页面", name: null, isMainFrame: true, fieldCount: fields.length, buttonCount: 0 }],
    formFields: fields,
    buttons: [],
    missingFields: [],
    totalFormItemCount: fields.length,
    locatorMap: {},
  };
}

// ═══════════════════════════════════════════════════════
//  Test 1: 请求体 null→"" 映射 + 无 options + 无 locator
// ═══════════════════════════════════════════════════════

async function testNullToStringMapping(): Promise<boolean> {
  console.log("── Test 1: null→\"\" 映射 + 结构验证 ──");

  const fields: FieldCandidate[] = [
    makeField({
      elementId: "field-1",
      label: null,
      placeholder: null,
      name: null,
      id: null,
      section: { title: null, index: 0 },
      nearbyText: null,
      controlHint: "unknown",
    }),
    makeField({
      elementId: "field-2",
      label: "出生日期",
      placeholder: "请选择出生日期",
      name: "birthday",
      id: "birth-input",
      type: "text",
      readonly: true,
      controlHint: "date_picker",
      section: { title: "基本信息", index: 0 },
    }),
  ];

  const scanResult = makeScanResult(fields);

  installFetchMock();
  mockResponse = {
    status: 200,
    body: [
      { elementId: "field-1", field: "未知", field_type: "unknown", value: "" },
      { elementId: "field-2", field: "出生日期", field_type: "basic.birthday", value: "1998-06-15", confidence: 0.92 },
    ],
  };

  const result = await generateFillPlan(scanResult);

  // ── 验证请求体 ──
  const body = capturedBody as Array<Record<string, unknown>>;
  ok(Array.isArray(body), "请求体应是数组");
  strictEqual(body.length, 2, "应发送 2 个字段");

  // field-1: 所有 null→""
  strictEqual(body[0].elementId, "field-1");
  strictEqual(body[0].label, "", "null label → \"\"");
  strictEqual(body[0].placeholder, "", "null placeholder → \"\"");
  strictEqual(body[0].name, "", "null name → \"\"");
  strictEqual(body[0].id, "", "null id → \"\"");
  strictEqual(body[0].context, "none", "无 section/controlHint → \"none\"");

  // 不应含 options
  ok(!("options" in body[0]), "请求体不应含 options");
  // 不应含 locator
  ok(!("locator" in body[0]), "请求体不应含 locator");
  const bodyStr = JSON.stringify(body);
  ok(!bodyStr.includes('"css"'), "请求体不应含 css");
  ok(!bodyStr.includes('"xpath"'), "请求体不应含 xpath");

  // field-2: 正常值
  strictEqual(body[1].label, "出生日期");
  strictEqual(body[1].context, "section:基本信息; control:date_picker");

  // ── 验证响应映射 ──
  strictEqual(result.success, true);
  strictEqual(result.fillPlans.length, 2);

  const fp1 = result.fillPlans[0];
  strictEqual(fp1.elementId, "field-1");
  strictEqual(fp1.fieldLabel, "未知");
  strictEqual(fp1.fieldType, "unknown");
  strictEqual(fp1.suggestedValue, "");
  strictEqual(fp1.controlHint, "unknown");

  const fp2 = result.fillPlans[1];
  strictEqual(fp2.elementId, "field-2");
  strictEqual(fp2.fieldLabel, "出生日期");
  strictEqual(fp2.fieldType, "basic.birthday");
  strictEqual(fp2.suggestedValue, "1998-06-15");
  strictEqual(fp2.controlHint, "date_picker");
  strictEqual(fp2.confidence, 0.92);

  console.log("  ✅ null→\"\" 全部正确");
  console.log("  ✅ 请求不含 options / locator / css / xpath");
  console.log("  ✅ 响应 field→fieldLabel, field_type→fieldType, controlHint 回查正确\n");
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 2: value 是 Any → String(value ?? "")
// ═══════════════════════════════════════════════════════

async function testValueToString(): Promise<boolean> {
  console.log("── Test 2: value Any → String() ──");

  const scanResult = makeScanResult([makeField()]);

  installFetchMock();
  mockResponse = {
    status: 200,
    body: [
      { elementId: "field-1", field: "年龄", field_type: "basic.age", value: 25 },
    ],
  };

  let result = await generateFillPlan(scanResult);
  strictEqual(result.fillPlans[0].suggestedValue, "25", "数字 25 → 字符串 \"25\"");

  // null value
  mockResponse = {
    status: 200,
    body: [
      { elementId: "field-1", field: "备注", field_type: "basic.note", value: null },
    ],
  };
  result = await generateFillPlan(scanResult);
  strictEqual(result.fillPlans[0].suggestedValue, "", "null → \"\"");
  console.log("  ✅ 25 → \"25\", null → \"\"\n");
  return true;
}

// ═══════════════════════════════════════════════════════
//  Test 3: elementId 缺失 → throw
// ═══════════════════════════════════════════════════════

async function testMissingElementIdThrows(): Promise<boolean> {
  console.log("── Test 3: 缺 elementId → throw ──");

  const scanResult = makeScanResult([makeField()]);

  installFetchMock();
  mockResponse = {
    status: 200,
    body: [
      { field: "未知字段", field_type: "unknown", value: "test" },
    ],
  };

  try {
    await generateFillPlan(scanResult);
    console.log("  ❌ 应该抛异常但没抛");
    return false;
  } catch (err) {
    ok((err as Error).message.includes("elementId"), `异常消息应含 "elementId": ${(err as Error).message}`);
    ok((err as Error).message.includes("格式异常"), `异常消息应含 "格式异常": ${(err as Error).message}`);
    console.log(`  ✅ 正确抛出: ${(err as Error).message}\n`);
    return true;
  }
}

// ═══════════════════════════════════════════════════════
//  Test 4: 服务端返回非数组 → throw
// ═══════════════════════════════════════════════════════

async function testNonArrayResponse(): Promise<boolean> {
  console.log("── Test 4: 非数组响应 → throw ──");

  const scanResult = makeScanResult([makeField()]);

  installFetchMock();
  mockResponse = { status: 200, body: { error: "something" } };

  try {
    await generateFillPlan(scanResult);
    console.log("  ❌ 应该抛异常");
    return false;
  } catch (err) {
    ok((err as Error).message.includes("数组"), `异常消息应含 "数组": ${(err as Error).message}`);
    console.log(`  ✅ 正确抛出: ${(err as Error).message}\n`);
    return true;
  }
}

// ═══════════════════════════════════════════════════════
//  Test 5: 空字段列表
// ═══════════════════════════════════════════════════════

async function testEmptyFields(): Promise<boolean> {
  console.log("── Test 5: 空字段列表 ──");

  const scanResult = makeScanResult([]);

  const result = await generateFillPlan(scanResult);
  strictEqual(result.fillPlans.length, 0);
  strictEqual(result.success, true);
  console.log("  ✅ 空字段正确返回 { fillPlans:[], success:true }\n");
  return true;
}

async function testLegacyChoiceFallbackIsNotInPlanningFlow(): Promise<boolean> {
  console.log("── Test 6: 选项决策与语义规划分离 ──");
  const scanResult = makeScanResult([
    makeField({
      elementId: "field-id-type",
      label: "请选择证件类型",
      controlHint: "combobox",
    }),
    makeField({
      elementId: "field-phone-type",
      label: "请选择手机号类型",
      controlHint: "combobox",
    }),
  ]);
  installFetchMock();
  mockResponse = { status: 200, body: [] };
  const result = await generateFillPlan(scanResult);
  strictEqual(result.fillPlans.length, 0);
  const legacy = addDeterministicChoicePlans(scanResult.formFields, []);
  strictEqual(legacy.length, 2);
  console.log("  ✅ 主规划不注入固定选项；旧规则仅保留为兼容层\n");
  return true;
}

async function testProfileBackedFallbacks(): Promise<boolean> {
  console.log("── Test 7: 基础资料字段兜底 ──");
  const fields = [
    makeField({ elementId: "field-id", label: "请输入证件号码" }),
    makeField({ elementId: "field-id-type", label: "请选择证件类型", controlHint: "combobox" }),
    makeField({ elementId: "field-phone-type", label: "请选择手机号类型", controlHint: "combobox" }),
    makeField({ elementId: "field-native", label: "请输入籍贯" }),
    makeField({ elementId: "field-household", label: "请选择户籍所在地", controlHint: "combobox" }),
  ];
  const plans = addProfileBackedPlans(fields, [], {
    identity_document_number: "DEMO_ID_NUMBER_NOT_REAL",
    identity_document_type: "身份证",
    phone_type: "手机",
    native_place: "四川省",
    household_registration: "德阳市",
  });
  strictEqual(plans.length, 5);
  strictEqual(plans[0].fieldType, "basic.identity_document_number");
  strictEqual(plans[0].suggestedValue, "DEMO_ID_NUMBER_NOT_REAL");
  strictEqual(plans[1].fieldType, "basic.identity_document_type");
  strictEqual(plans[1].suggestedValue, "身份证");
  strictEqual(plans[2].fieldType, "basic.phone_type");
  strictEqual(plans[2].suggestedValue, "手机");
  strictEqual(plans[3].fieldType, "basic.native_place");
  strictEqual(plans[3].suggestedValue, "四川省");
  strictEqual(plans[4].fieldType, "basic.household_registration");
  strictEqual(plans[4].suggestedValue, "四川省/德阳市");
  strictEqual(plans[4].controlHint, "combobox");
  console.log("  ✅ 证件号码、籍贯和级联户籍从基础资料补充\n");
  return true;
}

// ═══════════════════════════════════════════════════════
//  Main
// ═══════════════════════════════════════════════════════

async function main(): Promise<void> {
  console.log("server-client 接口转换测试\n");

  const tests: Array<{ name: string; fn: () => Promise<boolean> }> = [
    { name: "null→\"\" 映射", fn: testNullToStringMapping },
    { name: "value→String", fn: testValueToString },
    { name: "缺 elementId→throw", fn: testMissingElementIdThrows },
    { name: "非数组→throw", fn: testNonArrayResponse },
    { name: "空字段列表", fn: testEmptyFields },
    { name: "选项决策与语义规划分离", fn: testLegacyChoiceFallbackIsNotInPlanningFlow },
    { name: "基础资料字段兜底", fn: testProfileBackedFallbacks },
  ];

  let passed = 0;
  let failed = 0;

  for (const test of tests) {
    try {
      if (await test.fn()) passed++;
      else failed++;
    } catch (err) {
      console.log(`  💥 异常: ${(err as Error).message}\n`);
      failed++;
    }
  }

  console.log(`────────`);
  console.log(`${passed} passed, ${failed} failed, ${tests.length} total`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
