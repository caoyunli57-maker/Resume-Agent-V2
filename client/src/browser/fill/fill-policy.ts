import type { FillPlanEntry } from "../../api/server-client.js";

export interface FillPolicyDecision {
  allowed: boolean;
  reason: string;
}

export const MIN_EXECUTION_CONFIDENCE = 0.8;

const ALLOWED_CONTROL_HINTS = new Set([
  "text",
  "textarea",
  "dropdown",
  "select",
  "combobox",
  "date_picker",
  "month_picker",
  "file",
  "rich_text",
  "radio",
  "radio_group",
]);
const FORBIDDEN_CONTROL_HINTS = new Set([
  "unknown",
  "checkbox",
  "checkbox_group",
]);

function semanticMismatch(entry: FillPlanEntry): string | null {
  const label = entry.fieldLabel.normalize("NFKC").toLowerCase();
  if (
    entry.fieldType === "education.school" &&
    /(院校|学校).*(类型|类别|性质)|(类型|类别|性质).*(院校|学校)/i.test(label)
  ) {
    return "field label asks for school type, not school name";
  }
  return null;
}

/** Central safety policy for real form execution. */
export function canExecute(entry: FillPlanEntry): FillPolicyDecision {
  if (!entry.suggestedValue) {
    return { allowed: false, reason: "empty value" };
  }

  if (!entry.fieldType || entry.fieldType === "unknown") {
    return { allowed: false, reason: `unknown fieldType: "${entry.fieldType}"` };
  }

  const confidence = entry.confidence ?? 0;
  if (confidence < MIN_EXECUTION_CONFIDENCE) {
    return {
      allowed: false,
      reason: `low confidence (${confidence} < ${MIN_EXECUTION_CONFIDENCE})`,
    };
  }

  if (FORBIDDEN_CONTROL_HINTS.has(entry.controlHint)) {
    return {
      allowed: false,
      reason: `unsupported controlHint: "${entry.controlHint}"`,
    };
  }

  if (!ALLOWED_CONTROL_HINTS.has(entry.controlHint)) {
    return {
      allowed: false,
      reason: `controlHint not allowed: "${entry.controlHint}"`,
    };
  }

  const mismatch = semanticMismatch(entry);
  if (mismatch) {
    return { allowed: false, reason: `semantic mismatch: ${mismatch}` };
  }

  return { allowed: true, reason: "supported safe control" };
}
