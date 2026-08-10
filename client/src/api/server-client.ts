/**
 * 服务器 HTTP 客户端 — Phase 1.8
 *
 * 新增:
 * - 每次 generateFillPlan() 自动保存 debug/api/request_{ts}.json + response_{ts}.json
 * - 请求/响应内容脱敏 (不保存手机号/邮箱/身份证等 PII)
 * - HTTP 耗时统计
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { FieldCandidate, PageScanResult } from "../browser/page-parser.js";
import type { AppliedChoiceDecision } from "../agent-loop/types.js";
import { config } from "../config/config.js";

// ═══════════════════════════════════════════
//  类型
// ═══════════════════════════════════════════

interface ServerFillPlanItem {
  elementId?: string;
  element_id?: string;
  field: string;
  field_type: string;
  value: unknown;
  confidence?: number;
  instanceIndex?: number;
  instance_index?: number;
}

interface ServerFieldRequest {
  elementId: string;
  tag: string;
  type: string;
  label: string;
  placeholder: string;
  name: string;
  id: string;
  context: string;
}

export interface FillPlanEntry {
  elementId: string;
  fieldLabel: string;
  fieldType: string;
  suggestedValue: string;
  controlHint: string;
  confidence?: number;
  instanceIndex?: number;
  /** Set only after the decision phase chooses a browser-observed option. */
  choice?: AppliedChoiceDecision;
}

export interface FillPlanResponse {
  fillPlans: FillPlanEntry[];
  success: boolean;
  messages?: string[];
}

// ═══════════════════════════════════════════
//  Debug 工具
// ═══════════════════════════════════════════

const API_DEBUG_DIR = join(config.debug.outputDir, "api");

function ensureDebugDir(): void {
  mkdirSync(API_DEBUG_DIR, { recursive: true });
}

/**
 * 脱敏字段名 — 不保存 phone/email/id_number 等敏感信息
 */
const SENSITIVE_LABEL_PATTERNS = /(电话|手机|phone|邮箱|email|证件号|身份证|id_card|id_number|password|密码|银行卡|bank)/i;

function sanitizeLabel(label: string): string {
  if (SENSITIVE_LABEL_PATTERNS.test(label)) {
    return `[REDACTED:${label.substring(0, 2)}**]`;
  }
  return label;
}

function sanitizedRequestDebug(requestBody: ServerFieldRequest[]): unknown[] {
  return requestBody.map((f) => ({
    elementId: f.elementId,
    label: sanitizeLabel(f.label),
    context: f.context,
  }));
}

function sanitizedResponseDebug(fillPlans: FillPlanEntry[]): unknown[] {
  return fillPlans.map((fp) => ({
    elementId: fp.elementId,
    fieldType: fp.fieldType,
    confidence: fp.confidence ?? null,
    valueLength: fp.suggestedValue.length,
    controlHint: fp.controlHint,
    instanceIndex: fp.instanceIndex ?? null,
  }));
}

// ═══════════════════════════════════════════
//  映射
// ═══════════════════════════════════════════

function toServerField(f: FieldCandidate): ServerFieldRequest {
  const contextParts: string[] = [];
  if (f.section?.title) contextParts.push(`section:${f.section.title}`);
  if (f.formItem?.label) contextParts.push(`question:${f.formItem.label}`);
  if (f.nearbyText) contextParts.push(`nearby:${f.nearbyText}`);
  if (f.controlHint && f.controlHint !== "unknown") contextParts.push(`control:${f.controlHint}`);
  if (f.group?.groupId) {
    contextParts.push(
      `group:${f.group.groupId};instanceIndex:${f.group.groupIndex};groupTotal:${f.group.groupTotal}`,
    );
  }

  return {
    elementId: f.elementId,
    tag: f.tag,
    type: f.type,
    label: f.label ?? "",
    placeholder: f.placeholder ?? "",
    name: f.name ?? "",
    id: f.id ?? "",
    context: contextParts.join("; ") || "none",
  };
}

function fromServerItem(
  item: ServerFillPlanItem,
  fieldMap: Map<string, FieldCandidate>,
): FillPlanEntry {
  const eId = item.elementId ?? item.element_id;
  if (!eId) {
    throw new Error(
      `服务端返回格式异常: 缺少 elementId — ${JSON.stringify(item).substring(0, 200)}`,
    );
  }

  const originalField = fieldMap.get(eId);

  return {
    elementId: eId,
    fieldLabel: item.field,
    fieldType: item.field_type,
    suggestedValue: String(item.value ?? ""),
    controlHint: originalField?.controlHint ?? "unknown",
    confidence: item.confidence,
    instanceIndex: item.instanceIndex ?? item.instance_index,
  };
}

const DETERMINISTIC_CHOICE_RULES: Array<{
  label: RegExp;
  fieldType: string;
  value: string;
}> = [
  {
    label: /证件(类型|类别)|身份证件(类型|类别)/i,
    fieldType: "basic.identity_document_type",
    value: "身份证",
  },
  {
    label: /手机(号)?(类型|类别)|电话(类型|类别)/i,
    fieldType: "basic.phone_type",
    value: "手机",
  },
];

const PROFILE_BACKED_RULES: Array<{
  label: RegExp;
  fieldType: string;
  profileKey: string;
}> = [
  { label: /证件(类型|类别)|身份证件(类型|类别)/i, fieldType: "basic.identity_document_type", profileKey: "identity_document_type" },
  { label: /手机(号)?(类型|类别)|电话(类型|类别)/i, fieldType: "basic.phone_type", profileKey: "phone_type" },
  { label: /证件号码|身份证号|身份证号码/i, fieldType: "basic.identity_document_number", profileKey: "identity_document_number" },
  { label: /户籍|户口所在地/i, fieldType: "basic.household_registration", profileKey: "household_registration" },
  { label: /籍贯/i, fieldType: "basic.native_place", profileKey: "native_place" },
  { label: /国籍/i, fieldType: "basic.nationality", profileKey: "nationality" },
  { label: /政治面貌/i, fieldType: "basic.political_status", profileKey: "political_status" },
  { label: /民族/i, fieldType: "basic.ethnicity", profileKey: "ethnicity" },
  { label: /婚姻状况|婚姻状态/i, fieldType: "basic.marital_status", profileKey: "marital_status" },
  { label: /出生日期|出生年月|生日/i, fieldType: "basic.birth_date", profileKey: "birth_date" },
  { label: /年龄/i, fieldType: "basic.age", profileKey: "age" },
];

function candidateLabel(field: FieldCandidate): string {
  return [field.formItem?.label, field.label, field.placeholder, field.ariaLabel, field.nearbyText]
    .filter(Boolean)
    .join(" ");
}

type DeclarationKey =
  | "has_relatives_or_close_contacts_at_employer"
  | "has_other_full_or_part_time_job"
  | "has_investment_or_profit_entity"
  | "has_relatives_or_close_contacts_at_competitor_or_customer"
  | "has_conflict_of_interest";

const DECLARATION_RULES: Array<{ key: DeclarationKey; fieldType: string; question: RegExp }> = [
  {
    key: "has_relatives_or_close_contacts_at_competitor_or_customer",
    fieldType: "declaration.competitor_or_customer_relationship",
    question: /(?:亲属|亲戚|亲友|朋友|密切关系).*(?:竞争|客户|供应商|关联|利益相关)|(?:竞争|客户|供应商|关联|利益相关).*(?:亲属|亲戚|亲友|朋友|密切关系)/iu,
  },
  {
    key: "has_relatives_or_close_contacts_at_employer",
    fieldType: "declaration.employer_relationship",
    question: /(?:亲属|亲戚|亲友|朋友|密切关系|认识).*(?:本公司|本企业|应聘公司|雇主|公司任职)|(?:本公司|本企业|应聘公司|雇主).*(?:亲属|亲戚|亲友|朋友|密切关系|认识)/iu,
  },
  {
    key: "has_other_full_or_part_time_job",
    fieldType: "declaration.other_employment",
    question: /(?:其他|另一|同时).*(?:全职|兼职|工作|任职|劳动关系|咨询)|(?:全职|兼职|劳动关系).*(?:其他|另一|同时|在职)/iu,
  },
  {
    key: "has_investment_or_profit_entity",
    fieldType: "declaration.investment_or_business_interest",
    question: /(?:投资|持股|股权|出资|经营|创办).*(?:公司|企业|组织|实体|机构)|(?:盈利|营利|获利).*(?:组织|机构|公司|实体)/iu,
  },
  {
    key: "has_conflict_of_interest",
    fieldType: "declaration.conflict_of_interest",
    question: /利益冲突|冲突.*利益|潜在冲突|conflict\s+of\s+interest/iu,
  },
];

function radioOptionText(field: FieldCandidate): string {
  return [field.label, field.ariaLabel, field.value].filter(Boolean).join(" ").normalize("NFKC").trim();
}

function optionRepresentsBoolean(field: FieldCandidate, expected: boolean): boolean {
  const text = radioOptionText(field);
  return expected
    ? /^(是|有|存在|同意|yes|true|1)(?:\s|$)/iu.test(text)
    : /^(否|无|没有|不存在|不同意|no|false|0)(?:\s|$)/iu.test(text);
}

function isDeclarationField(field: FieldCandidate): boolean {
  return ["radio", "radio_group"].includes(field.controlHint) &&
    DECLARATION_RULES.some((rule) => rule.question.test(candidateLabel(field)));
}

function isManualRecruitmentSource(field: FieldCandidate): boolean {
  return /(?:通过|从|何种方式|如何).*(?:了解|得知).*(?:校招|招聘|职位|信息)|(?:校招|招聘)(?:信息)?来源/iu
    .test(candidateLabel(field));
}

/**
 * Deterministically applies explicitly saved compliance facts. The model may
 * classify the page, but it never invents a declaration answer. Only a native
 * page option that visibly represents the saved boolean is targeted.
 */
export function addDeclarationPlans(
  fields: FieldCandidate[],
  plans: FillPlanEntry[],
  profile: Record<string, unknown>,
): FillPlanEntry[] {
  const declarations = profile.declarations;
  if (!declarations || typeof declarations !== "object") return plans;
  let result = [...plans];
  for (const rule of DECLARATION_RULES) {
    const stored = (declarations as Record<string, unknown>)[rule.key];
    if (typeof stored !== "boolean") continue;
    const candidates = fields.filter((field) =>
      ["radio", "radio_group"].includes(field.controlHint) && rule.question.test(candidateLabel(field))
    );
    if (candidates.length === 0) continue;
    const target = candidates.find((field) => optionRepresentsBoolean(field, stored));
    if (!target) continue;
    const candidateIds = new Set(candidates.map((field) => field.elementId));
    result = result.filter((plan) => !candidateIds.has(plan.elementId));
    result.push({
      elementId: target.elementId,
      fieldLabel: target.formItem?.label ?? target.label ?? rule.key,
      fieldType: rule.fieldType,
      suggestedValue: stored ? "是" : "否",
      controlHint: target.controlHint,
      confidence: 1,
    });
  }
  return result;
}

type ProjectProfileRecord = {
  name?: unknown;
  role?: unknown;
  start?: unknown;
  end?: unknown;
  description?: unknown;
};

const PROJECT_FIELD_RULES: Array<{
  label: RegExp;
  fieldType: string;
  key: keyof ProjectProfileRecord;
}> = [
  { label: /\u9879\u76ee\u540d\u79f0|project\s*name/iu, fieldType: "project.name", key: "name" },
  { label: /\u804c\u52a1|\u9879\u76ee\u89d2\u8272|\u62c5\u4efb\u89d2\u8272|\brole\b/iu, fieldType: "project.role", key: "role" },
  { label: /\u5f00\u59cb\u65f6\u95f4|\u5f00\u59cb\u65e5\u671f|start\s*(date|time)?/iu, fieldType: "project.start_date", key: "start" },
  { label: /\u7ed3\u675f\u65f6\u95f4|\u7ed3\u675f\u65e5\u671f|end\s*(date|time)?/iu, fieldType: "project.end_date", key: "end" },
  { label: /\u9879\u76ee\u63cf\u8ff0|\u9879\u76ee\u4ecb\u7ecd|project\s*description/iu, fieldType: "project.description", key: "description" },
];

function isProjectScan(scanResult: PageScanResult): boolean {
  return scanResult.formFields.some((field) =>
    field.section.title === "项目经历" ||
    field.group.groupId === "project-repeat" ||
    /\u9879\u76ee\u540d\u79f0|project\s*name/iu.test(candidateLabel(field))
  );
}

async function loadProjectsForFallback(): Promise<ProjectProfileRecord[]> {
  try {
    const response = await fetch(`${config.server.baseUrl}/profile/projects`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return [];
    const payload = await response.json() as { projects?: ProjectProfileRecord[] };
    return Array.isArray(payload.projects) ? payload.projects : [];
  } catch {
    return [];
  }
}

export function addProjectBackedPlans(
  fields: FieldCandidate[],
  plans: FillPlanEntry[],
  projects: ProjectProfileRecord[],
): FillPlanEntry[] {
  const result = [...plans];
  for (const field of fields) {
    const rule = PROJECT_FIELD_RULES.find((candidate) =>
      candidate.label.test(candidateLabel(field))
    );
    if (!rule) continue;
    const instanceIndex = Math.max(0, field.group.groupIndex);
    const project = projects[instanceIndex];
    const suggestedValue = String(project?.[rule.key] ?? "").trim();
    if (!suggestedValue) continue;
    const alreadyPlanned = result.some((plan) =>
      plan.elementId === field.elementId &&
      (plan.instanceIndex ?? instanceIndex) === instanceIndex
    );
    if (alreadyPlanned) continue;
    result.push({
      elementId: field.elementId,
      fieldLabel: field.label ?? field.placeholder ?? rule.key,
      fieldType: rule.fieldType,
      suggestedValue,
      controlHint: field.controlHint,
      confidence: 1,
      instanceIndex,
    });
  }
  return result;
}

function profileBackedValue(
  rule: (typeof PROFILE_BACKED_RULES)[number],
  profile: Record<string, unknown>,
): string {
  const value = String(profile[rule.profileKey] ?? "").trim();
  if (rule.profileKey !== "household_registration" || !value) return value;

  // Cascaders usually need province/city to be selected one level at a time.
  const province = String(profile.native_place ?? "").trim();
  const normalizeRegion = (region: string) => region.replace(/\s+/g, "").replace(/[省市区县]$/u, "");
  if (province && !normalizeRegion(value).includes(normalizeRegion(province))) {
    return `${province}/${value}`;
  }
  return value;
}

export function addDeterministicChoicePlans(
  fields: FieldCandidate[],
  plans: FillPlanEntry[],
): FillPlanEntry[] {
  const result = [...plans];
  for (const field of fields) {
    if (!["combobox", "dropdown", "select"].includes(field.controlHint)) continue;
    const label = candidateLabel(field);
    const rule = DETERMINISTIC_CHOICE_RULES.find((candidate) => candidate.label.test(label));
    if (!rule) continue;
    const deterministic: FillPlanEntry = {
      elementId: field.elementId,
      fieldLabel: field.label ?? field.placeholder ?? "确定性下拉字段",
      fieldType: rule.fieldType,
      suggestedValue: rule.value,
      controlHint: field.controlHint,
      confidence: 1,
    };
    const existingIndex = result.findIndex((plan) => plan.elementId === field.elementId);
    if (existingIndex >= 0) result[existingIndex] = deterministic;
    else result.push(deterministic);
  }
  return result;
}

export function addProfileBackedPlans(
  fields: FieldCandidate[],
  plans: FillPlanEntry[],
  profile: Record<string, unknown>,
): FillPlanEntry[] {
  const result = [...plans];
  for (const field of fields) {
    // Semantic planning is authoritative. This legacy helper only supplies
    // server-omitted profile fields; it must not overwrite a model decision.
    if (result.some((plan) => plan.elementId === field.elementId)) continue;
    const rule = PROFILE_BACKED_RULES.find((candidate) => candidate.label.test(candidateLabel(field)));
    if (!rule) continue;
    const suggestedValue = profileBackedValue(rule, profile);
    if (!suggestedValue) continue;
    const profilePlan: FillPlanEntry = {
      elementId: field.elementId,
      fieldLabel: field.label ?? field.placeholder ?? rule.profileKey,
      fieldType: rule.fieldType,
      suggestedValue,
      controlHint: field.controlHint,
      confidence: 1,
    };
    const existingIndex = result.findIndex((plan) => plan.elementId === field.elementId);
    if (existingIndex >= 0) result[existingIndex] = profilePlan;
    else result.push(profilePlan);
  }
  return result;
}

async function loadBasicProfileForFallback(): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(`${config.server.baseUrl}/profile/basic`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const profile = await response.json();
    return typeof profile === "object" && profile !== null
      ? profile as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function normalizeGraduationDate(value: unknown): string | null {
  const text = String(value ?? "").trim().replace(/[.年/]/gu, "-").replace(/月|日/gu, "");
  const match = text.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/u);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  // The education profile historically stored only YYYY.MM. Treat an end
  // month as inclusive and use its final calendar day for a day-level control.
  const day = match[3] ? Number(match[3]) : new Date(Date.UTC(year, month, 0)).getUTCDate();
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

async function loadGraduationDateForFallback(): Promise<string | null> {
  try {
    const response = await fetch(`${config.server.baseUrl}/profile/education`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const payload = await response.json() as { education?: Array<Record<string, unknown>> };
    const dates = (Array.isArray(payload.education) ? payload.education : [])
      .map((item) => normalizeGraduationDate(item.end))
      .filter((value): value is string => Boolean(value))
      .sort();
    return dates.at(-1) ?? null;
  } catch {
    return null;
  }
}

function addGraduationDatePlan(
  fields: FieldCandidate[],
  plans: FillPlanEntry[],
  graduationDate: string | null,
): FillPlanEntry[] {
  if (!graduationDate) return plans;
  const field = fields.find((candidate) =>
    candidate.type === "date" && /毕业时间|毕业日期/u.test(candidateLabel(candidate))
  );
  if (!field) return plans;
  const plan: FillPlanEntry = {
    elementId: field.elementId,
    fieldLabel: field.label ?? "请选择毕业时间",
    fieldType: "education.end_date",
    suggestedValue: graduationDate,
    controlHint: "date_picker",
    confidence: 1,
  };
  const result = [...plans];
  const existingIndex = result.findIndex((item) => item.elementId === field.elementId);
  if (existingIndex >= 0) result[existingIndex] = plan;
  else result.push(plan);
  return result;
}

// ═══════════════════════════════════════════
//  HTTP
// ═══════════════════════════════════════════

export async function generateFillPlan(
  scanResult: PageScanResult,
): Promise<FillPlanResponse> {
  const allFields = scanResult.formFields;

  if (allFields.length === 0) {
    return { fillPlans: [], success: true };
  }

  const tTotalStart = Date.now();
  const hasDeclarationFields = allFields.some(isDeclarationField);
  const preloadedProfile = hasDeclarationFields
    ? await loadBasicProfileForFallback()
    : null;
  const directDeclarationPlans = preloadedProfile
    ? addDeclarationPlans(allFields, [], preloadedProfile)
    : [];
  // Confirmed declarations are deterministic and recruitment source must be
  // answered from the actual application context. Neither belongs in the LLM
  // request, which avoids a slow inference that cannot safely add information.
  const fields = allFields.filter((field) =>
    !isDeclarationField(field) && !isManualRecruitmentSource(field)
  );

  if (fields.length === 0) {
    console.log(
      `[server-client] 快速通道: ${directDeclarationPlans.length} 条合规声明，跳过 Qwen ` +
      `(total: ${Date.now() - tTotalStart}ms)`,
    );
    return { fillPlans: directDeclarationPlans, success: true };
  }

  const requestBody: ServerFieldRequest[] = fields.map(toServerField);

  const fieldMap = new Map<string, FieldCandidate>();
  for (const f of fields) fieldMap.set(f.elementId, f);

  const url = `${config.server.baseUrl}/generate-fill-plan`;
  const TIMEOUT = config.server.timeout;

  console.log(`[server-client] POST ${url}`);
  console.log(`[server-client] 发送 ${requestBody.length} 个字段 (${JSON.stringify(requestBody).length} bytes)`);

  // ── 保存请求 debug ──
  ensureDebugDir();
  const ts = Date.now();
  const requestDebug = {
    url,
    fieldCount: requestBody.length,
    fields: sanitizedRequestDebug(requestBody),
    timestamp: new Date(ts).toISOString(),
  };
  writeFileSync(
    join(API_DEBUG_DIR, `request_${ts}.json`),
    JSON.stringify(requestDebug, null, 2),
    "utf-8",
  );

  // ── HTTP 请求 ──
  const tHttpStart = Date.now();
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg.includes("abort") || msg.includes("timeout")) {
      throw new Error(`服务端请求超时 (${TIMEOUT / 1000}s)`);
    }
    throw new Error(`服务端请求失败: ${msg}`);
  }

  const tHttpEnd = Date.now();
  const httpMs = tHttpEnd - tHttpStart;

  if (!response.ok) {
    const errorText = await response.text().catch(() => "(无法读取响应体)");
    throw new Error(`服务端返回错误 ${response.status}: ${errorText}`);
  }

  const raw: unknown = await response.json();

  if (!Array.isArray(raw)) {
    throw new Error(
      `服务端返回格式异常，期望数组，收到: ${typeof raw}`,
    );
  }

  const rawItems = raw as ServerFillPlanItem[];

  const serverPlans: FillPlanEntry[] = rawItems.map((item) =>
    fromServerItem(item, fieldMap),
  );
  // Semantic planning deliberately stays separate from option decision. Do not
  // inject field-specific values such as “手机” here: the decision phase will
  // choose only from browser-observed options.
  const choicePlans = [...serverPlans, ...directDeclarationPlans];
  const needsProfileFallback = allFields.some((field) =>
    PROFILE_BACKED_RULES.some((rule) => rule.label.test(candidateLabel(field))) ||
    DECLARATION_RULES.some((rule) => rule.question.test(candidateLabel(field)))
  );
  const needsGraduationFallback = allFields.some((field) =>
    field.type === "date" && /毕业时间|毕业日期/u.test(candidateLabel(field))
  );
  const needsProjectFallback = isProjectScan(scanResult);
  const [profile, graduationDate, projects] = await Promise.all([
    preloadedProfile
      ? Promise.resolve(preloadedProfile)
      : needsProfileFallback ? loadBasicProfileForFallback() : Promise.resolve(null),
    needsGraduationFallback ? loadGraduationDateForFallback() : Promise.resolve(null),
    needsProjectFallback ? loadProjectsForFallback() : Promise.resolve([]),
  ]);
  const profilePlans = profile ? addProfileBackedPlans(allFields, choicePlans, profile) : choicePlans;
  const declarationPlans = profile ? addDeclarationPlans(allFields, profilePlans, profile) : profilePlans;
  const projectPlans = projects.length > 0
    ? addProjectBackedPlans(allFields, declarationPlans, projects)
    : declarationPlans;
  const fillPlans = addGraduationDatePlan(allFields, projectPlans, graduationDate);
  const addedProfileCount = fillPlans.length - serverPlans.length;

  const tTotalEnd = Date.now();
  const totalMs = tTotalEnd - tTotalStart;

  console.log(`[server-client] 收到 ${fillPlans.length} 条填写计划`);
  if (addedProfileCount > 0) {
    console.log(`[server-client] 客户端从基础资料补充 ${addedProfileCount} 条填写计划`);
  }
  console.log(`[server-client] HTTP: ${httpMs}ms | total: ${totalMs}ms`);

  // ── 保存响应 debug ──
  const responseDebug = {
    url,
    planCount: fillPlans.length,
    httpMs,
    totalMs,
    plans: sanitizedResponseDebug(fillPlans),
    timestamp: new Date().toISOString(),
  };
  writeFileSync(
    join(API_DEBUG_DIR, `response_${ts}.json`),
    JSON.stringify(responseDebug, null, 2),
    "utf-8",
  );

  return {
    fillPlans,
    success: true,
    messages: [
      ...(addedProfileCount > 0 ? [`已从基础资料补充 ${addedProfileCount} 个服务端遗漏字段`] : []),
    ],
  };
}
