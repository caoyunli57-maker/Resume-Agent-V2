import { strictEqual, ok } from "node:assert";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FieldCandidate, PageScanResult } from "../browser/page-parser.js";
import { DeepSeekClient } from "../llm/deepseek-client.js";
import { LocalProfileStore } from "../profile/local-profile-store.js";
import { generateDeepSeekFillPlan } from "./deepseek-fill-plan.js";

function field(elementId: string, label: string): FieldCandidate {
  return {
    elementId, tag: "input", type: "text", label, placeholder: label, name: null, id: null,
    ariaLabel: null, role: null, required: true, visible: true, disabled: false, readonly: false,
    nearbyText: null, options: null, controlHint: "text",
    locator: { id: null, name: null, testId: null, ariaLabel: null, placeholder: label, label, css: null, xpath: null },
    frame: { isInFrame: false, frameUrl: null, frameName: null, frameIndex: 0 },
    section: { title: "个人信息", index: 0 }, group: { groupId: null, groupIndex: 0, groupTotal: 1 },
    formItem: null,
  };
}

const directory = mkdtempSync(join(tmpdir(), "rm-v2-profile-"));
writeFileSync(join(directory, "basic.json"), JSON.stringify({
  name: "Demo Candidate",
  location: "示例城市",
}), "utf8");
writeFileSync(join(directory, "education.json"), JSON.stringify({
  education: [
    { school: "Graduate School", education_level: "硕士研究生", study_mode: "全日制" },
    { school: "Undergraduate School", education_level: "本科", study_mode: "全日制" },
  ],
}), "utf8");

let requestBody = "";
const fetchMock = async (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
  requestBody = String(init?.body ?? "");
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      mappings: [{ elementId: "field-location", fieldType: "basic.location", confidence: 0.96 }],
    }) } }],
    usage: { prompt_tokens: 80, completion_tokens: 20, total_tokens: 100 },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
};

const educationField = field("field-school", "学校名称");
educationField.section = { title: "教育经历", index: 1 };
educationField.group = { groupId: "education-repeat", groupIndex: 0, groupTotal: 1 };
const fields = [field("field-name", "姓名"), field("field-location", "当前常住地址"), educationField];
const scan: PageScanResult = {
  timestamp: new Date().toISOString(), page: { url: "https://example.invalid/apply", title: "Demo" },
  frames: [], formFields: fields, buttons: [], missingFields: [], totalFormItemCount: fields.length, locatorMap: {},
};
const client = new DeepSeekClient(fetchMock as typeof fetch, "test-key", "https://api.deepseek.com", "test-model");
const result = await generateDeepSeekFillPlan(scan, client, new LocalProfileStore(directory));

strictEqual(result.fillPlans.length, 4);
strictEqual(result.fillPlans[0].fieldType, "basic.name");
strictEqual(result.fillPlans[0].suggestedValue, "Demo Candidate");
strictEqual(result.fillPlans[1].fieldType, "basic.location");
strictEqual(result.fillPlans[1].suggestedValue, "示例城市");
strictEqual(result.fillPlans[2].suggestedValue, "Graduate School");
strictEqual(result.fillPlans[2].instanceIndex, 0);
strictEqual(result.fillPlans[3].suggestedValue, "Undergraduate School");
strictEqual(result.fillPlans[3].instanceIndex, 1);
ok(!requestBody.includes("Demo Candidate"));
ok(!requestBody.includes("示例城市"));
ok(!requestBody.includes("Graduate School"));
ok(!requestBody.includes("Undergraduate School"));

function educationChoice(
  elementId: string,
  label: string,
  groupIndex: number,
  controlHint: "select" | "combobox",
): FieldCandidate {
  const candidate = field(elementId, label);
  candidate.tag = controlHint === "select" ? "select" : "div";
  candidate.type = controlHint === "select" ? "select-one" : "text";
  candidate.controlHint = controlHint;
  candidate.section = { title: "教育经历", index: 1 };
  candidate.group = { groupId: "education-repeat", groupIndex, groupTotal: 2 };
  return candidate;
}

const duplicateChoiceFields = [
  educationChoice("degree-select-0", "学历", 0, "select"),
  educationChoice("mode-select-0", "学习形式", 0, "select"),
  educationChoice("degree-select-1", "学历", 1, "select"),
  educationChoice("mode-select-1", "学习形式", 1, "select"),
  educationChoice("degree-portal-a", "本科 本科", 1, "combobox"),
  educationChoice("mode-portal-a", "请选择学习形式", 1, "combobox"),
  educationChoice("degree-portal-b", "本科 本科", 1, "combobox"),
  educationChoice("mode-portal-b", "请选择学习形式", 1, "combobox"),
];
const duplicateChoiceScan: PageScanResult = {
  ...scan,
  formFields: duplicateChoiceFields,
  totalFormItemCount: duplicateChoiceFields.length,
};
const duplicateChoiceResult = await generateDeepSeekFillPlan(
  duplicateChoiceScan,
  client,
  new LocalProfileStore(directory),
);
strictEqual(duplicateChoiceResult.fillPlans.length, 4);
strictEqual(
  duplicateChoiceResult.fillPlans.map((plan) => plan.elementId).join(","),
  "degree-select-0,mode-select-0,degree-select-1,mode-select-1",
);
strictEqual(duplicateChoiceResult.fillPlans[0].suggestedValue, "硕士研究生");
strictEqual(duplicateChoiceResult.fillPlans[2].suggestedValue, "本科");
console.log("deepseek-fill-plan: rule-first mapping, AI fallback, private values and repeat counts passed");
