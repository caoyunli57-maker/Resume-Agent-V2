import { ok, strictEqual } from "node:assert";
import type { Page } from "playwright";
import type { FillPlanEntry } from "../../api/server-client.js";
import type {
  FieldCandidate,
  PageScanResult,
} from "../page-parser.js";
import {
  detectMissingGroupInstances,
  groupInstanceCount,
  isAllowedAddButtonLabel,
  repeatGroupHandler,
  selectAddButton,
} from "./repeat-group-handler.js";

function field(
  elementId: string,
  label: string,
  groupIndex: number,
  groupTotal: number,
): FieldCandidate {
  return {
    elementId,
    tag: "input",
    type: "text",
    label,
    placeholder: null,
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
      placeholder: null,
      label,
      css: `input[data-test="${elementId}"]`,
      xpath: `//div[@data-group-index="${groupIndex}"]//input[@data-test="${elementId}"]`,
    },
    frame: { isInFrame: false, frameUrl: null, frameName: null, frameIndex: 0 },
    section: { title: "教育经历", index: 1 },
    group: { groupId: "education-group", groupIndex, groupTotal },
    formItem: null,
  };
}

function button(elementId: string, label: string): FieldCandidate {
  return {
    ...field(elementId, label, 0, 1),
    tag: "button",
    type: "button",
    section: { title: null, index: 0 },
    group: { groupId: null, groupIndex: 0, groupTotal: 1 },
    locator: {
      id: null,
      name: null,
      testId: null,
      ariaLabel: null,
      placeholder: null,
      label,
      css: `button[data-test="${elementId}"]`,
      xpath: `//button[@data-test="${elementId}"]`,
    },
  };
}

function scan(fields: FieldCandidate[], buttons: FieldCandidate[]): PageScanResult {
  return {
    timestamp: new Date(0).toISOString(),
    page: { url: "https://example.test/resume", title: "Resume" },
    frames: [],
    formFields: fields,
    buttons,
    missingFields: [],
    totalFormItemCount: fields.length,
    locatorMap: Object.fromEntries(
      [...fields, ...buttons].map((candidate) => [candidate.elementId, candidate.locator]),
    ),
  };
}

function plan(elementId: string, value: string): FillPlanEntry {
  return {
    elementId,
    fieldLabel: "学校",
    fieldType: "education.school",
    suggestedValue: value,
    controlHint: "text",
    confidence: 0.95,
  };
}

async function main(): Promise<void> {
  strictEqual(isAllowedAddButtonLabel("添加"), true);
  strictEqual(isAllowedAddButtonLabel("+ 添加一项"), true);
  strictEqual(isAllowedAddButtonLabel("立即添加"), true);
  strictEqual(isAllowedAddButtonLabel("+ 新增教育经历"), true);
  strictEqual(isAllowedAddButtonLabel("Add experience"), true);
  strictEqual(isAllowedAddButtonLabel("保存"), false);
  strictEqual(isAllowedAddButtonLabel("添加并提交"), false);

  const first = field("field-1", "学校", 0, 1);
  const initial = scan(
    [first],
    [button("btn-1", "添加教育经历"), button("btn-2", "添加项目经历")],
  );
  strictEqual(groupInstanceCount(initial, "education-group"), 1);
  strictEqual(selectAddButton(initial, "education-group", "教育经历")?.elementId, "btn-1");
  const emptyState = scan([], [
    button("btn-header", "+ 添加一项"),
    button("btn-empty", "立即添加"),
  ]);
  strictEqual(
    selectAddButton(emptyState, "education", "education")?.elementId,
    "btn-empty",
  );

  const missing = detectMissingGroupInstances(
    initial,
    [plan("field-1", "第一所学校"), plan("field-1", "第二所学校")],
  );
  strictEqual(missing.length, 1);
  strictEqual(missing[0].currentCount, 1);
  strictEqual(missing[0].requiredCount, 2);
  strictEqual(missing[0].missingCount, 1);

  const updatedFirst = field("field-1", "学校", 0, 2);
  const second = field("field-2", "学校", 1, 2);
  const updated = scan([updatedFirst, second], initial.buttons);
  let clicked = 0;
  let rescanned = 0;
  const page = { waitForTimeout: async () => {} } as unknown as Page;
  const ensured = await repeatGroupHandler.ensureGroupInstance(page, initial, {
    groupId: "education-group",
    targetGroupIndex: 1,
    sectionTitle: "教育经历",
    dryRun: false,
    clickButton: async (_page, selected) => {
      strictEqual(selected.elementId, "btn-1");
      clicked++;
    },
    rescan: async () => {
      rescanned++;
      return updated;
    },
  });
  strictEqual(ensured.success, true);
  strictEqual(ensured.addedInstances, 1);
  strictEqual(ensured.groupCountAfter, 2);
  strictEqual(clicked, 1);
  ok(rescanned >= 1);
  ok(ensured.newFieldElementIds.includes("field-2"));

  const noButtonScan = scan([field("field-a", "学校", 0, 1)], []);
  const degraded = await repeatGroupHandler.ensureGroupInstance(page, noButtonScan, {
    groupId: "education-group",
    targetGroupIndex: 1,
    sectionTitle: "教育经历",
    dryRun: false,
    rescan: async () => noButtonScan,
  });
  strictEqual(degraded.success, false);
  strictEqual(degraded.reason, "add_button_not_found_or_ambiguous");
  strictEqual(degraded.addedInstances, 0);

  console.log("repeat-group-handler: 4 scenarios passed, 0 failed");
}

main();
