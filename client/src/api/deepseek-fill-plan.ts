import type { FieldCandidate, PageScanResult } from "../browser/page-parser.js";
import { DeepSeekClient } from "../llm/deepseek-client.js";
import { LocalProfileStore } from "../profile/local-profile-store.js";
import type { FillPlanEntry, FillPlanResponse } from "./server-client.js";

interface ModelMapping {
  elementId?: unknown;
  fieldType?: unknown;
  confidence?: unknown;
}

interface ModelMappingResponse {
  mappings?: ModelMapping[];
}

const ALLOWED_FIELD_TYPES = new Set([
  "basic.name", "basic.gender", "basic.birth_date", "basic.phone", "basic.phone_type",
  "basic.email", "basic.identity_document_type", "basic.identity_document_number",
  "basic.native_place", "basic.household_registration", "basic.location", "basic.nationality",
  "basic.ethnicity", "basic.political_status", "basic.marital_status", "basic.graduation_date",
  "basic.latest_graduate_school_type", "basic.hobbies", "basic.self_evaluation", "basic.languages",
  "basic.job_intention", "basic.expected_monthly_salary", "basic.expected_annual_salary",
  "education.city", "education.school", "education.major_category", "education.major",
  "education.education_level", "education.degree", "education.study_mode",
  "education.start_date", "education.end_date", "education.description",
  "project.name", "project.role", "project.start_date", "project.end_date", "project.description",
  "experience.company", "experience.position", "experience.department",
  "experience.start_date", "experience.end_date", "experience.description",
  "preference.position", "preference.city", "preference.industry", "preference.salary",
  "skill.summary",
]);

const SYSTEM_PROMPT = `你是招聘表单字段分类器。你只识别字段语义，绝不生成、猜测或改写用户资料。
输出一个 JSON 对象：{"mappings":[{"elementId":"field-1","fieldType":"basic.name","confidence":0.99}]}。
fieldType 必须来自以下集合：${[...ALLOWED_FIELD_TYPES].join(", ")}。
无法可靠识别的字段不要放入 mappings。不得输出 value、suggestedValue、姓名、电话、邮箱或任何个人信息。`;

function semanticText(field: FieldCandidate): string {
  return [
    field.section.title,
    field.formItem?.label,
    field.label,
    field.placeholder,
    field.ariaLabel,
    field.name,
    field.group.groupId,
  ].filter(Boolean).join(" ").normalize("NFKC");
}

function classifyKnownField(field: FieldCandidate): string | null {
  const text = semanticText(field);
  const education = /教育经历|学历|院校|education/iu.test(`${field.section.title ?? ""} ${field.group.groupId ?? ""}`);
  const project = /项目经历|project/iu.test(`${field.section.title ?? ""} ${field.group.groupId ?? ""}`);
  const experience = /实习经历|工作经历|任职经历|internship|employment|work-experience/iu.test(`${field.section.title ?? ""} ${field.group.groupId ?? ""}`);

  if (project) {
    if (/项目名称|project\s*name/iu.test(text)) return "project.name";
    if (/职务|角色|role/iu.test(text)) return "project.role";
    if (/开始时间|开始日期|start/iu.test(text)) return "project.start_date";
    if (/结束时间|结束日期|end/iu.test(text)) return "project.end_date";
    if (/项目描述|项目介绍|description/iu.test(text)) return "project.description";
  }
  if (experience) {
    if (/公司|单位|雇主|company|employer/iu.test(text)) return "experience.company";
    if (/职位|岗位|职务|position|job\s*title/iu.test(text)) return "experience.position";
    if (/部门|department/iu.test(text)) return "experience.department";
    if (/开始时间|开始日期|入职|start/iu.test(text)) return "experience.start_date";
    if (/结束时间|结束日期|离职|end/iu.test(text)) return "experience.end_date";
    if (/工作描述|工作内容|主要职责|实习描述|description/iu.test(text)) return "experience.description";
  }
  if (education) {
    if (/城市|所在地|city/iu.test(text)) return "education.city";
    if (/学校名称|毕业院校|院校名称|school|university/iu.test(text)) return "education.school";
    if (/专业类别|学科类别|major\s*category/iu.test(text)) return "education.major_category";
    if (/专业名称|所学专业|major/iu.test(text)) return "education.major";
    if (/学习形式|培养方式|study\s*mode/iu.test(text)) return "education.study_mode";
    if (/学历|教育程度|education\s*level/iu.test(text)) return "education.education_level";
    if (/学位|degree/iu.test(text)) return "education.degree";
    if (/开始时间|入学时间|start/iu.test(text)) return "education.start_date";
    if (/结束时间|毕业时间|end/iu.test(text)) return "education.end_date";
    if (/教育描述|在校经历|description/iu.test(text)) return "education.description";
  }

  if (/手机号类型|电话类型|phone\s*type/iu.test(text)) return "basic.phone_type";
  if (/手机号码|手机号|联系电话|电话号码|\bphone\b|mobile/iu.test(text)) return "basic.phone";
  if (/邮箱|电子邮件|e-?mail/iu.test(text)) return "basic.email";
  if (/证件类型|document\s*type|id\s*type/iu.test(text)) return "basic.identity_document_type";
  if (/证件号码|身份证号|document\s*(number|no)|id\s*(number|no)/iu.test(text)) return "basic.identity_document_number";
  if (/姓名|真实姓名|full\s*name|candidate\s*name/iu.test(text)) return "basic.name";
  if (/性别|gender|sex/iu.test(text)) return "basic.gender";
  if (/出生日期|生日|birth/iu.test(text)) return "basic.birth_date";
  if (/政治面貌/iu.test(text)) return "basic.political_status";
  if (/民族|ethnicity/iu.test(text)) return "basic.ethnicity";
  if (/籍贯|native\s*place/iu.test(text)) return "basic.native_place";
  if (/户籍|户口/iu.test(text)) return "basic.household_registration";
  if (/婚姻状况|marital/iu.test(text)) return "basic.marital_status";
  if (/兴趣爱好|hobb/iu.test(text)) return "basic.hobbies";
  if (/自我评价|性格特征|self.?evaluation/iu.test(text)) return "basic.self_evaluation";
  if (/语言能力|语言|language/iu.test(text)) return "basic.languages";
  if (/求职意向|期望职位|目标岗位/iu.test(text)) return "basic.job_intention";
  if (/期望月薪|月薪/iu.test(text)) return "basic.expected_monthly_salary";
  if (/期望年薪|年薪/iu.test(text)) return "basic.expected_annual_salary";
  if (/最近毕业院校类型|院校类型/iu.test(text)) return "basic.latest_graduate_school_type";
  if (/毕业时间|毕业日期/iu.test(text)) return "basic.graduation_date";
  return null;
}

function modelField(field: FieldCandidate): Record<string, unknown> {
  return {
    elementId: field.elementId,
    label: field.label ?? "",
    placeholder: field.placeholder ?? "",
    formLabel: field.formItem?.label ?? "",
    section: field.section.title ?? "",
    group: field.group.groupId ?? "",
    control: field.controlHint,
    required: field.required,
  };
}

type RepeatNamespace = "education" | "project" | "experience";

// Several recruitment sites expose one logical education dropdown twice: the
// real <select> inside the resume card and a portal/mirror combobox rendered at
// the end of <body>.  The mirror can be assigned to the last repeated card by
// DOM proximity, which makes it overwrite a graduate degree with the
// undergraduate value.  Keep exactly one deterministic control per record for
// these single-choice fields, preferring the native select when it exists.
const DEDUPED_REPEAT_CHOICE_FIELDS = new Set([
  "education.education_level",
  "education.study_mode",
]);

function choiceControlRank(field: FieldCandidate): number {
  if (field.controlHint === "select") return 3;
  if (field.controlHint === "combobox") return 2;
  return 1;
}

function repeatNamespace(fieldType: string): RepeatNamespace | null {
  const namespace = fieldType.split(".", 1)[0];
  return namespace === "education" || namespace === "project" || namespace === "experience"
    ? namespace
    : null;
}

export async function generateDeepSeekFillPlan(
  scanResult: PageScanResult,
  deepSeek = new DeepSeekClient(),
  profile = new LocalProfileStore(),
): Promise<FillPlanResponse> {
  const startedAt = Date.now();
  const mappings = new Map<string, { fieldType: string; confidence: number; source: "rule" | "deepseek" }>();
  const unknownFields: FieldCandidate[] = [];

  for (const field of scanResult.formFields) {
    const fieldType = classifyKnownField(field);
    if (fieldType) mappings.set(field.elementId, { fieldType, confidence: 1, source: "rule" });
    else unknownFields.push(field);
  }

  if (unknownFields.length > 0) {
    console.log(`[deepseek] 本地规则已识别 ${mappings.size} 个字段，发送 ${unknownFields.length} 个未知字段。`);
    const response = await deepSeek.completeJson<ModelMappingResponse>(SYSTEM_PROMPT, {
      fields: unknownFields.map(modelField),
    });
    const expected = new Set(unknownFields.map((field) => field.elementId));
    for (const item of Array.isArray(response.mappings) ? response.mappings : []) {
      if (typeof item.elementId !== "string" || !expected.has(item.elementId)) continue;
      if (typeof item.fieldType !== "string" || !ALLOWED_FIELD_TYPES.has(item.fieldType)) continue;
      const confidence = typeof item.confidence === "number" ? item.confidence : 0.8;
      mappings.set(item.elementId, { fieldType: item.fieldType, confidence, source: "deepseek" });
    }
  } else {
    console.log(`[deepseek] ${mappings.size} 个字段全部由本地规则识别，本轮无需调用 API。`);
  }

  const preferredRepeatChoice = new Map<string, FieldCandidate>();
  for (const field of scanResult.formFields) {
    const mapping = mappings.get(field.elementId);
    if (!mapping || !DEDUPED_REPEAT_CHOICE_FIELDS.has(mapping.fieldType)) continue;
    const instanceIndex = Math.max(0, field.group.groupIndex);
    const key = `${mapping.fieldType}\u0000${instanceIndex}`;
    const current = preferredRepeatChoice.get(key);
    if (!current || choiceControlRank(field) > choiceControlRank(current)) {
      preferredRepeatChoice.set(key, field);
    }
  }

  const fillPlans: FillPlanEntry[] = [];
  for (const field of scanResult.formFields) {
    const mapping = mappings.get(field.elementId);
    if (!mapping) continue;
    const instanceIndex = Math.max(0, field.group.groupIndex);
    if (DEDUPED_REPEAT_CHOICE_FIELDS.has(mapping.fieldType)) {
      const key = `${mapping.fieldType}\u0000${instanceIndex}`;
      if (preferredRepeatChoice.get(key)?.elementId !== field.elementId) continue;
    }
    const value = profile.resolve(mapping.fieldType, instanceIndex);
    if (!value) continue;
    fillPlans.push({
      elementId: field.elementId,
      fieldLabel: field.formItem?.label ?? field.label ?? field.placeholder ?? mapping.fieldType,
      fieldType: mapping.fieldType,
      suggestedValue: value,
      controlHint: field.controlHint,
      confidence: mapping.confidence,
      instanceIndex,
    });
  }

  // Existing DOM rows do not describe how many resume records are stored locally.
  // Add one planning-only template entry per missing record. The repeat handler
  // uses instanceIndex to click the safe "add experience" button, rescans, and
  // then regenerates real plans against the newly created DOM controls.
  const groupedFields = new Map<string, FieldCandidate[]>();
  for (const field of scanResult.formFields) {
    if (!field.group.groupId) continue;
    const mapping = mappings.get(field.elementId);
    if (!mapping || !repeatNamespace(mapping.fieldType)) continue;
    const members = groupedFields.get(field.group.groupId) ?? [];
    members.push(field);
    groupedFields.set(field.group.groupId, members);
  }
  let repeatTemplates = 0;
  for (const fields of groupedFields.values()) {
    const mapped = fields
      .map((field) => ({ field, mapping: mappings.get(field.elementId)! }))
      .filter(({ mapping }) => repeatNamespace(mapping.fieldType));
    const namespace = mapped.length ? repeatNamespace(mapped[0].mapping.fieldType) : null;
    if (!namespace) continue;
    const currentCount = Math.max(
      1,
      ...fields.map((field) => Math.max(field.group.groupTotal, field.group.groupIndex + 1)),
    );
    const requiredCount = profile.collectionCount(namespace);
    for (let instanceIndex = currentCount; instanceIndex < requiredCount; instanceIndex++) {
      const template = mapped
        .map(({ field, mapping }) => ({
          field,
          mapping,
          value: profile.resolve(mapping.fieldType, instanceIndex),
        }))
        .find((candidate) => Boolean(candidate.value));
      if (!template) continue;
      fillPlans.push({
        elementId: template.field.elementId,
        fieldLabel: template.field.formItem?.label ?? template.field.label ?? template.mapping.fieldType,
        fieldType: template.mapping.fieldType,
        suggestedValue: template.value,
        controlHint: template.field.controlHint,
        confidence: template.mapping.confidence,
        instanceIndex,
      });
      repeatTemplates++;
    }
  }
  if (repeatTemplates > 0) {
    console.log(`[deepseek] 本地资料要求新增 ${repeatTemplates} 个重复经历实例。`);
  }
  const deepSeekCount = [...mappings.values()].filter((item) => item.source === "deepseek").length;
  console.log(
    `[deepseek] 生成 ${fillPlans.length} 条本地值填写计划（规则 ${mappings.size - deepSeekCount}，AI ${deepSeekCount}，` +
    `${Date.now() - startedAt}ms，新增提示 ${repeatTemplates}）`,
  );
  return {
    fillPlans,
    success: true,
    messages: [`本地资料源: ${profile.describe()}`],
  };
}
