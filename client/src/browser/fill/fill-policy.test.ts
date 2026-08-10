import { strictEqual, ok } from "node:assert";
import type { FillPlanEntry } from "../../api/server-client.js";
import { canExecute, MIN_EXECUTION_CONFIDENCE } from "./fill-policy.js";

function makeEntry(overrides: Partial<FillPlanEntry> = {}): FillPlanEntry {
  return {
    elementId: "field-1",
    fieldLabel: "测试字段",
    fieldType: "basic.name",
    suggestedValue: "测试值",
    controlHint: "text",
    confidence: 0.95,
    ...overrides,
  };
}

function main(): void {
  strictEqual(canExecute(makeEntry()).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "textarea" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "dropdown" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "select" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "combobox" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "date_picker" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "month_picker" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "file", fieldType: "resume.file" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "rich_text" })).allowed, true);
  strictEqual(canExecute(makeEntry({ controlHint: "radio", suggestedValue: "否", fieldType: "declaration.conflict_of_interest" })).allowed, true);
  strictEqual(
    canExecute(makeEntry({ confidence: MIN_EXECUTION_CONFIDENCE })).allowed,
    true,
  );

  const blockedHints = [
    "unknown",
    "checkbox",
  ];
  for (const controlHint of blockedHints) {
    const decision = canExecute(makeEntry({ controlHint }));
    strictEqual(decision.allowed, false, `${controlHint} 必须禁止执行`);
    ok(decision.reason.length > 0);
  }

  strictEqual(canExecute(makeEntry({ confidence: 0.79 })).allowed, false);
  strictEqual(canExecute(makeEntry({ fieldType: "unknown" })).allowed, false);
  strictEqual(canExecute(makeEntry({ suggestedValue: "" })).allowed, false);
  strictEqual(
    canExecute(makeEntry({
      fieldLabel: "请选择最近毕业院校类型",
      fieldType: "education.school",
      suggestedValue: "示例研究生院校",
      controlHint: "combobox",
    })).allowed,
    false,
  );

  console.log("fill-policy: semantic mismatch guard passed");
}

main();
