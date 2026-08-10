/**
 * 页面解析器 — Phase 1.6
 *
 * 升级:
 * - FormItem-centric 扫描：以容器为中心发现字段
 * - Section Context：从祖先容器提取所属区域
 * - Group/Repeat Context：识别重复区块
 * - controlHint：推断实际控件类型
 * - 遗漏字段检测报告
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";

// ═══════════════════════════════════════════
//  类型定义
// ═══════════════════════════════════════════

export interface LocatorInfo {
  id: string | null;
  name: string | null;
  testId: string | null;
  ariaLabel: string | null;
  placeholder: string | null;
  label: string | null;
  css: string | null;
  xpath: string | null;
  /** Zero-based occurrence among controls sharing the same placeholder. */
  placeholderIndex?: number;
  /** Zero-based occurrence among controls sharing the same name. */
  nameIndex?: number;
  /** Zero-based occurrence among controls sharing the same accessible label. */
  labelIndex?: number;
}

export interface FrameInfo {
  isInFrame: boolean;
  frameUrl: string | null;
  frameName: string | null;
  frameIndex: number;
}

/** 字段所属的区域上下文 */
export interface SectionContext {
  /** 区域标题（如 "教育经历"、"工作经历"、"基本信息"） */
  title: string | null;
  /** 区域内序号（第几个 section，从 0 开始） */
  index: number;
}

/** 可重复区块的 group 信息 */
export interface GroupContext {
  /** 同一组 block 的 ID（如 "education-group"） */
  groupId: string | null;
  /** 组内序号（0 = 第一段经历，1 = 第二段...） */
  groupIndex: number;
  /** 组内 block 总数 */
  groupTotal: number;
}

/** 控件类型推断 */
export type ControlHint =
  | "text"
  | "textarea"
  | "radio"
  | "radio_group"
  | "checkbox"
  | "checkbox_group"
  | "select"
  | "combobox"
  | "dropdown"
  | "date_picker"
  | "month_picker"
  | "year_picker"
  | "rich_text"
  | "unknown";

export interface SelectOption {
  value: string | null;
  text: string;
}

/**
 * FormItem 容器原始信息（浏览器端提取）
 */
export interface FormItemInfo {
  /** 容器内发现的 label 文本 */
  label: string | null;
  /** 是否标记为必填 */
  required: boolean;
  /** 容器 class 列表 */
  containerClass: string | null;
  /** 是否在容器内发现了控件 */
  controlDetected: boolean;
  /** 发现控件的简要描述 */
  rawControlInfo: string | null;
}

/**
 * 字段候选 — 供 AI Server 进行语义匹配的核心数据结构
 */
export interface FieldCandidate {
  /** 客户端分配的稳定 ID */
  elementId: string;
  /** HTML 标签名 */
  tag: string;
  /** 输入类型 */
  type: string;
  /** Current native control value (not the user's filled profile value). */
  value?: string | null;
  /** 最佳推测的 label 文本 */
  label: string | null;
  /** placeholder 属性 */
  placeholder: string | null;
  /** name 属性 */
  name: string | null;
  /** id 属性 */
  id: string | null;
  /** aria-label 属性 */
  ariaLabel: string | null;
  /** ARIA role */
  role: string | null;
  /** 是否必填 */
  required: boolean;
  /** 是否可见 */
  visible: boolean;
  /** 是否禁用 */
  disabled: boolean;
  /** 是否只读 */
  readonly: boolean;
  /** 父容器附近的描述文本 */
  nearbyText: string | null;
  /** select/combobox 的选项列表 */
  options: SelectOption[] | null;
  /** 控件类型推断 */
  controlHint: ControlHint;
  /** 定位器信息 */
  locator: LocatorInfo;
  /** 所属 Frame 信息 */
  frame: FrameInfo;
  /** 区域上下文 */
  section: SectionContext;
  /** 重复组上下文 */
  group: GroupContext;
  /** FormItem 容器原始信息 */
  formItem: FormItemInfo | null;
}

/**
 * 遗漏字段 — 有 label 但未识别到控件的 FormItem
 */
export interface MissingField {
  index: number;
  label: string | null;
  containerTag: string;
  containerClass: string | null;
  containerXPath: string;
  innerHTML: string;
}

// ═══════════════════════════════════════════
//  浏览器端脚本返回类型
// ═══════════════════════════════════════════

interface RawFieldData {
  tag: string;
  type: string;
  value?: string | null;
  label: string | null;
  placeholder: string | null;
  name: string | null;
  id: string | null;
  ariaLabel: string | null;
  role: string | null;
  required: boolean;
  visible: boolean;
  disabled: boolean;
  readonly: boolean;
  nearbyText: string | null;
  options: SelectOption[] | null;
  controlHint: string;
  locator: LocatorInfo;
  formItem: FormItemInfo | null;
  /** 浏览器端已检测的 section 标题 */
  sectionTitle?: string | null;
}

interface RawFrameResult {
  url: string;
  title: string;
  formFields: RawFieldData[];
  buttons: RawFieldData[];
  formItemContainers: Array<{
    label: string | null;
    required: boolean;
    containerClass: string | null;
    controlDetected: boolean;
    rawControlInfo: string | null;
    containerTag: string;
    containerXPath: string;
    innerHTML: string;
  }>;
  missingFields: Array<{
    label: string | null;
    containerTag: string;
    containerClass: string | null;
    containerXPath: string;
    innerHTML: string;
  }>;
  totalFormItemCount: number;
  timestamp: string;
}

/**
 * 完整扫描结果
 */
export interface PageScanResult {
  timestamp: string;
  page: {
    url: string;
    title: string;
  };
  frames: Array<{
    frameIndex: number;
    url: string;
    title: string;
    name: string | null;
    isMainFrame: boolean;
    fieldCount: number;
    buttonCount: number;
  }>;
  /** 表单字段 */
  formFields: FieldCandidate[];
  /** 按钮 */
  buttons: FieldCandidate[];
  /** 有 label 但无控件的遗漏字段 */
  missingFields: MissingField[];
  /** 发现的 FormItem 总数 */
  totalFormItemCount: number;
  /** elementId → LocatorInfo 映射 */
  locatorMap: Record<string, LocatorInfo>;
}

// ═══════════════════════════════════════════
//  加载浏览器端脚本
// ═══════════════════════════════════════════

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const EXTRACT_SCRIPT = readFileSync(
  join(__dirname, "extract-form-elements.js"),
  "utf-8",
);

// ═══════════════════════════════════════════
//  Section & Group 上下文（Node.js 侧处理）
// ═══════════════════════════════════════════

/**
 * 从 RawFieldData 的 sectionTitle 构建 SectionContext
 */
function buildSectionContext(
  sectionTitle: string | null | undefined,
  sectionIndexMap: Record<string, number>,
  nextIndex: { value: number },
): SectionContext {
  if (sectionTitle) {
    if (!(sectionTitle in sectionIndexMap)) {
      sectionIndexMap[sectionTitle] = nextIndex.value++;
    }
    return { title: sectionTitle, index: sectionIndexMap[sectionTitle] };
  }
  return { title: null, index: 0 };
}

type RepeatSectionRule = {
  title: string;
  groupId: string;
  anchor: RegExp;
};

const REPEAT_SECTION_RULES: RepeatSectionRule[] = [
  {
    title: "项目经历",
    groupId: "project-repeat",
    anchor: /\u9879\u76ee\u540d\u79f0|project\s*name/iu,
  },
  {
    title: "教育经历",
    groupId: "education-repeat",
    anchor: /\u5b66\u6821\u540d\u79f0|\u9662\u6821\u540d\u79f0|school\s*name/iu,
  },
  {
    title: "工作经历",
    groupId: "experience-repeat",
    anchor: /\u516c\u53f8\u540d\u79f0|\u5355\u4f4d\u540d\u79f0|company\s*name/iu,
  },
];

function fieldSemanticText(field: FieldCandidate): string {
  return [field.label, field.placeholder, field.ariaLabel, field.nearbyText]
    .filter(Boolean)
    .join(" ")
    .normalize("NFKC");
}

/**
 * Assign every control in a repeated resume card to one stable semantic group.
 * The first semantic anchor (project name / school / company) starts row zero;
 * the next matching anchor starts row one, and so on. This avoids treating each
 * repeated label (year, month, role...) as an unrelated repeat group.
 */
function annotateSemanticRepeatRows(fields: FieldCandidate[]): void {
  for (const rule of REPEAT_SECTION_RULES) {
    const anchors = fields
      .map((field, index) => ({ field, index }))
      .filter(({ field }) => rule.anchor.test(fieldSemanticText(field)));
    if (anchors.length === 0) continue;

    for (let rowIndex = 0; rowIndex < anchors.length; rowIndex++) {
      const start = anchors[rowIndex].index;
      const end = anchors[rowIndex + 1]?.index ?? fields.length;
      for (let index = start; index < end; index++) {
        const field = fields[index];
        // Stop before a control that is explicitly part of a different known
        // section. Null/default sections are common on React recruitment forms.
        if (field.section.title && field.section.title !== rule.title) break;
        field.section = { title: rule.title, index: field.section.index };
        field.group = {
          groupId: rule.groupId,
          groupIndex: rowIndex,
          groupTotal: anchors.length,
        };
      }
    }
    return;
  }
}

function annotateLocatorOrdinals(fields: FieldCandidate[]): void {
  const occurrences = new Map<string, number>();
  for (const field of fields) {
    const values: Array<["placeholderIndex" | "nameIndex" | "labelIndex", string | null]> = [
      ["placeholderIndex", field.locator.placeholder],
      ["nameIndex", field.locator.name],
      ["labelIndex", field.locator.label],
    ];
    for (const [property, value] of values) {
      if (!value) continue;
      const key = `${field.frame.frameIndex}|${property}|${value}`;
      const index = occurrences.get(key) ?? 0;
      field.locator[property] = index;
      occurrences.set(key, index + 1);
    }
  }
}

/**
 * 为字段计算 group 信息
 * 识别同一 section 内的重复区块
 */
function annotateGroupContext(fields: FieldCandidate[]): void {
  annotateSemanticRepeatRows(fields);
  const sectionGroups: Record<string, FieldCandidate[]> = {};
  for (const f of fields) {
    const key = f.section.title ?? "__no_section__";
    if (!sectionGroups[key]) sectionGroups[key] = [];
    sectionGroups[key].push(f);
  }

  for (const [, secFields] of Object.entries(sectionGroups)) {
    const labelCounts: Record<string, number[]> = {};
    for (let i = 0; i < secFields.length; i++) {
      const label = secFields[i].label;
      if (label && !(label in labelCounts)) labelCounts[label] = [];
      if (label) labelCounts[label].push(i);
    }

    const repeatedLabels = Object.entries(labelCounts)
      .filter(([, indices]) => indices.length > 1)
      .map(([label]) => label);

    if (repeatedLabels.length > 0) {
      for (const label of repeatedLabels) {
        const indices = labelCounts[label];
        const groupId = `${label}-group`;
        for (let gi = 0; gi < indices.length; gi++) {
          if (secFields[indices[gi]].group.groupId) continue;
          secFields[indices[gi]].group = { groupId, groupIndex: gi, groupTotal: indices.length };
        }
      }
    }

    // 同 section 内未分配 group 的字段：基于 XPath 前缀相似性推断
    const groupAssignments = new Map<number, { groupId: string; groupIndex: number }>();
    for (let i = 0; i < secFields.length; i++) {
      if (secFields[i].group.groupId) continue;
      const xpath = secFields[i].locator.xpath || "";
      const parts = xpath.split("/");
      const prefix = parts.slice(0, Math.max(1, parts.length - 4)).join("/");

      let assigned = false;
      for (let j = 0; j < i; j++) {
        const prevXpath = secFields[j].locator.xpath || "";
        const prevParts = prevXpath.split("/");
        const prevPrefix = prevParts.slice(0, Math.max(1, prevParts.length - 4)).join("/");
        if (prefix === prevPrefix && groupAssignments.has(j)) {
          groupAssignments.set(i, groupAssignments.get(j)!);
          assigned = true;
          break;
        }
      }
      if (!assigned) {
        groupAssignments.set(i, { groupId: `${secFields[i].section.title ?? "default"}-block-0`, groupIndex: 0 });
      }
    }
    for (const [idx, grp] of groupAssignments) {
      secFields[idx].group = { groupId: grp.groupId, groupIndex: grp.groupIndex, groupTotal: 1 };
    }
  }
}

// ═══════════════════════════════════════════
//  核心解析逻辑
// ═══════════════════════════════════════════

export async function parsePage(page: Page): Promise<PageScanResult> {
  const allFrames = page.frames();
  const allFormFields: FieldCandidate[] = [];
  const allButtons: FieldCandidate[] = [];
  const allMissingFields: MissingField[] = [];
  const locatorMap: Record<string, LocatorInfo> = {};
  const framesSummary: PageScanResult["frames"] = [];

  let globalCounter = 0;
  let globalFormItemCount = 0;
  const sectionIndexMap: Record<string, number> = {};
  const nextSectionIndex = { value: 0 };

  for (let frameIndex = 0; frameIndex < allFrames.length; frameIndex++) {
    const frame = allFrames[frameIndex];

    let raw: RawFrameResult;
    try {
      raw = await frame.evaluate<RawFrameResult>(EXTRACT_SCRIPT);
    } catch (err) {
      console.warn(`[page-parser] Frame ${frameIndex} 提取失败: ${(err as Error).message}`);
      continue;
    }

    if (!raw || !raw.formFields) continue;

    const frameUrl = raw.url || frame.url();
    const isMainFrame = frameIndex === 0;
    globalFormItemCount += raw.totalFormItemCount || 0;

    // 处理 formFields — section 信息直接来自浏览器端 JS
    for (const field of raw.formFields) {
      globalCounter++;
      const elementId = `field-${globalCounter}`;

      const candidate: FieldCandidate = {
        elementId,
        tag: field.tag,
        type: field.type,
        value: field.value,
        label: field.label,
        placeholder: field.placeholder,
        name: field.name,
        id: field.id,
        ariaLabel: field.ariaLabel,
        role: field.role,
        required: field.required,
        visible: field.visible,
        disabled: field.disabled,
        readonly: field.readonly,
        nearbyText: field.nearbyText,
        options: field.options,
        controlHint: field.controlHint as ControlHint,
        locator: field.locator,
        frame: {
          isInFrame: !isMainFrame,
          frameUrl: isMainFrame ? null : frameUrl,
          frameName: frame.name() || null,
          frameIndex,
        },
        section: buildSectionContext(field.sectionTitle, sectionIndexMap, nextSectionIndex),
        group: { groupId: null, groupIndex: 0, groupTotal: 1 },
        formItem: field.formItem,
      };

      allFormFields.push(candidate);
      locatorMap[elementId] = field.locator;
    }

    // 处理 buttons
    for (const btn of raw.buttons) {
      globalCounter++;
      const elementId = `btn-${globalCounter}`;

      const candidate: FieldCandidate = {
        elementId,
        tag: btn.tag,
        type: btn.type,
        label: btn.label,
        placeholder: btn.placeholder,
        name: btn.name,
        id: btn.id,
        ariaLabel: btn.ariaLabel,
        role: btn.role,
        required: btn.required,
        visible: btn.visible,
        disabled: btn.disabled,
        readonly: btn.readonly,
        nearbyText: btn.nearbyText,
        options: btn.options,
        controlHint: btn.controlHint as ControlHint,
        locator: btn.locator,
        frame: {
          isInFrame: !isMainFrame,
          frameUrl: isMainFrame ? null : frameUrl,
          frameName: frame.name() || null,
          frameIndex,
        },
        section: { title: null, index: 0 },
        group: { groupId: null, groupIndex: 0, groupTotal: 1 },
        formItem: btn.formItem,
      };

      allButtons.push(candidate);
      locatorMap[elementId] = btn.locator;
    }

    // 处理遗漏字段
    for (let mi = 0; mi < (raw.missingFields || []).length; mi++) {
      const mf = raw.missingFields[mi];
      allMissingFields.push({
        index: mi + 1,
        label: mf.label,
        containerTag: mf.containerTag,
        containerClass: mf.containerClass,
        containerXPath: mf.containerXPath,
        innerHTML: mf.innerHTML,
      });
    }

    framesSummary.push({
      frameIndex,
      url: frameUrl,
      title: raw.title || "",
      name: frame.name() || null,
      isMainFrame,
      fieldCount: raw.formFields.length,
      buttonCount: raw.buttons.length,
    });
  }

  // Phase 1.6: 标注 group context（section 已在浏览器端提取）
  annotateGroupContext(allFormFields);
  annotateLocatorOrdinals(allFormFields);

  return {
    timestamp: new Date().toISOString(),
    page: {
      url: page.url(),
      title: await page.title(),
    },
    frames: framesSummary,
    formFields: allFormFields,
    buttons: allButtons,
    missingFields: allMissingFields,
    totalFormItemCount: globalFormItemCount,
    locatorMap,
  };
}

// ═══════════════════════════════════════════
//  输出工具
// ═══════════════════════════════════════════

export function summarizeResult(result: PageScanResult): string {
  const fieldTypeCounts: Record<string, number> = {};
  for (const f of result.formFields) {
    fieldTypeCounts[f.controlHint] = (fieldTypeCounts[f.controlHint] || 0) + 1;
  }

  const typeBreakdown = Object.entries(fieldTypeCounts)
    .sort(([, a], [, b]) => b - a)
    .map(([hint, count]) => `    ${hint}: ${count}`)
    .join("\n");

  return [
    `页面: ${result.page.title}`,
    `URL: ${result.page.url}`,
    `Frames: ${result.frames.length}`,
    `Form item containers: ${result.totalFormItemCount}`,
    `已识别表单字段: ${result.formFields.length}`,
    `按钮: ${result.buttons.length}`,
    `遗漏字段: ${result.missingFields.length}`,
    ``,
    `controlHint 分布:`,
    typeBreakdown,
  ].join("\n");
}

export function printFieldList(result: PageScanResult): void {
  for (const field of result.formFields) {
    const label = field.label || field.placeholder || field.ariaLabel || field.nearbyText || "(无标签)";
    const section = field.section.title ? ` [${field.section.title}]` : "";
    const group = field.group.groupId ? ` (组:${field.group.groupIndex + 1}/${field.group.groupTotal})` : "";
    const required = field.required ? " *" : "";
    const ctrl = ` [${field.controlHint}]`;

    console.log(`[${field.elementId}]${required}${ctrl}${section}${group}`);
    console.log(`  label: ${label}`);
    if (field.options && field.options.length > 0) {
      const preview = field.options.slice(0, 5).map((o) => o.text).join(", ");
      const more = field.options.length > 5 ? ` ... +${field.options.length - 5}` : "";
      console.log(`  options: [${preview}${more}]`);
    }
    console.log();
  }
}

export function printMissingFields(result: PageScanResult): void {
  if (result.missingFields.length === 0) return;
  console.log("── 遗漏字段（有 FormItem 但未识别控件）──\n");
  for (const mf of result.missingFields) {
    console.log(`[missing-${mf.index}]`);
    console.log(`  label: ${mf.label || "(无)"}`);
    console.log(`  container: <${mf.containerTag}${mf.containerClass ? ` class="${mf.containerClass}"` : ""}>`);
    console.log(`  innerHTML: ${mf.innerHTML.substring(0, 200)}`);
    console.log();
  }
}
