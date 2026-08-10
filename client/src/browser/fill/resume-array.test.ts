import { ok, strictEqual } from "node:assert";
import type { Page } from "playwright";
import { generateFillPlan } from "../../api/server-client.js";
import type { FieldCandidate, PageScanResult } from "../page-parser.js";
import {
  detectMissingGroupInstances,
  groupInstanceCount,
  repeatGroupHandler,
  selectAddButton,
} from "./repeat-group-handler.js";

function candidate(
  elementId: string,
  groupIndex: number,
  groupTotal: number,
): FieldCandidate {
  return {
    elementId,
    tag: "input",
    type: "text",
    label: "学校",
    placeholder: "请输入学校",
    name: null,
    id: null,
    ariaLabel: null,
    role: null,
    required: false,
    visible: true,
    disabled: false,
    readonly: false,
    nearbyText: null,
    options: null,
    controlHint: "text",
    locator: {
      id: null,
      name: null,
      testId: null,
      ariaLabel: null,
      placeholder: "请输入学校",
      label: "学校",
      css: `input[data-id="${elementId}"]`,
      xpath: `//section[@data-index="${groupIndex}"]//input`,
    },
    frame: { isInFrame: false, frameUrl: null, frameName: null, frameIndex: 0 },
    section: { title: "教育经历", index: 1 },
    group: { groupId: "education-group", groupIndex, groupTotal },
    formItem: null,
  };
}

function addButton(): FieldCandidate {
  return {
    ...candidate("btn-add", 0, 1),
    tag: "button",
    type: "button",
    label: "添加教育经历",
    group: { groupId: null, groupIndex: 0, groupTotal: 1 },
  };
}

function scan(fields: FieldCandidate[]): PageScanResult {
  const button = addButton();
  return {
    timestamp: new Date(0).toISOString(),
    page: { url: "https://example.test/resume", title: "Resume" },
    frames: [],
    formFields: fields,
    buttons: [button],
    missingFields: [],
    totalFormItemCount: fields.length,
    locatorMap: Object.fromEntries(
      [...fields, button].map((field) => [field.elementId, field.locator]),
    ),
  };
}

async function testClientPreservesArrayIndices(): Promise<void> {
  const originalFetch = globalThis.fetch;
  let requestContext = "";
  globalThis.fetch = (async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    requestContext = body[0].context;
    return new Response(JSON.stringify([
      {
        elementId: "field-school",
        field: "学校",
        field_type: "education.school",
        instanceIndex: 0,
        value: "School A",
        confidence: 0.95,
      },
      {
        elementId: "field-school",
        field: "学校",
        field_type: "education.school",
        instanceIndex: 1,
        value: "School B",
        confidence: 0.95,
      },
    ]), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    const response = await generateFillPlan(scan([candidate("field-school", 0, 1)]));
    strictEqual(response.fillPlans[0].instanceIndex, 0);
    strictEqual(response.fillPlans[1].instanceIndex, 1);
    ok(requestContext.includes("instanceIndex:0"));
    ok(requestContext.includes("groupTotal:1"));
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function testRepeatCountsZeroOneTwo(): Promise<void> {
  const zero = scan([]);
  const one = scan([candidate("field-0", 0, 1)]);
  const two = scan([
    candidate("field-0", 0, 2),
    candidate("field-1", 1, 2),
  ]);
  strictEqual(groupInstanceCount(zero, "education-group"), 0);
  strictEqual(groupInstanceCount(one, "education-group"), 1);
  strictEqual(groupInstanceCount(two, "education-group"), 2);

  const scans = [one, two];
  let clickCount = 0;
  const page = { waitForTimeout: async () => {} } as unknown as Page;
  const result = await repeatGroupHandler.ensureGroupInstance(page, zero, {
    groupId: "education-group",
    targetGroupIndex: 1,
    sectionTitle: "教育经历",
    dryRun: false,
    clickButton: async () => { clickCount++; },
    rescan: async () => scans.shift() ?? two,
  });
  strictEqual(result.success, true);
  strictEqual(result.addedInstances, 2);
  strictEqual(result.groupCountAfter, 2);
  strictEqual(clickCount, 2);

  const existing = await repeatGroupHandler.ensureGroupInstance(page, two, {
    groupId: "education-group",
    targetGroupIndex: 1,
    dryRun: false,
  });
  strictEqual(existing.reason, "group_instance_exists");
  strictEqual(existing.addedInstances, 0);
}

function testPlanSemanticFallbackForDefaultGroup(): void {
  const pageScan = scan([candidate("field-school", 0, 1)]);
  pageScan.formFields[0].group.groupId = "default-block-0";
  pageScan.formFields[0].section.title = null;
  const missing = detectMissingGroupInstances(pageScan, [
    {
      elementId: "field-school",
      fieldLabel: "School",
      fieldType: "education.school",
      instanceIndex: 0,
      suggestedValue: "School A",
      controlHint: "text",
      confidence: 0.95,
    },
    {
      elementId: "field-school",
      fieldLabel: "School",
      fieldType: "education.school",
      instanceIndex: 1,
      suggestedValue: "School B",
      controlHint: "text",
      confidence: 0.95,
    },
  ]);
  strictEqual(missing.length, 1);
  strictEqual(missing[0].sectionTitle, "education");
  ok(selectAddButton(pageScan, missing[0].groupId, missing[0].sectionTitle));

  const second = candidate("field-school-2", 0, 1);
  second.group.groupId = "default-block-0";
  second.section.title = null;
  pageScan.formFields.push(second);
  strictEqual(groupInstanceCount(pageScan, "default-block-0"), 2);
}

function testUnsafeSchoolTypePlanDoesNotExpandGroup(): void {
  const pageScan = scan([candidate("field-school-type", 0, 1)]);
  pageScan.formFields[0].group.groupId = "default-block-0";
  pageScan.formFields[0].section.title = null;
  const missing = detectMissingGroupInstances(pageScan, [
    {
      elementId: "field-school-type",
      fieldLabel: "请选择最近毕业院校类型",
      fieldType: "education.school",
      instanceIndex: 0,
      suggestedValue: "示例本科院校",
      controlHint: "combobox",
      confidence: 0.95,
    },
    {
      elementId: "field-school-type",
      fieldLabel: "请选择最近毕业院校类型",
      fieldType: "education.school",
      instanceIndex: 1,
      suggestedValue: "示例研究生院校",
      controlHint: "combobox",
      confidence: 0.95,
    },
  ]);
  strictEqual(missing.length, 0);
}

async function main(): Promise<void> {
  await testClientPreservesArrayIndices();
  await testRepeatCountsZeroOneTwo();
  testPlanSemanticFallbackForDefaultGroup();
  testUnsafeSchoolTypePlanDoesNotExpandGroup();
  console.log("resume-array: education[0]/education[1] and 0/1/2 instances passed");
}

main();
