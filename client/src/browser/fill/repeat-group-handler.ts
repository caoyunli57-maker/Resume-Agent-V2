import type { Page } from "playwright";
import type { FillPlanEntry } from "../../api/server-client.js";
import { generateFillPlan } from "../../api/fill-plan-service.js";
import {
  parsePage,
  type FieldCandidate,
  type PageScanResult,
} from "../page-parser.js";
import { executeFillPlan } from "./fill-executor.js";
import { canExecute } from "./fill-policy.js";
import { resolveLocator } from "./locator-resolver.js";
import type { FillResult } from "./types.js";

const FORBIDDEN_BUTTON_PATTERN = /(保存|提交|下一步|save|submit|next)/iu;
const GENERIC_ADD_PATTERN = /^(?:\+?(?:添加|新增)|\+?添加一项|立即添加|\+?add)$/iu;
const ADD_BUTTON_PATTERNS = [
  GENERIC_ADD_PATTERN,
  /^\+?(?:添加|新增)(?:教育经历|项目经历|工作经历|实习经历|经历|项目|工作|教育)?$/u,
  /^\+?增加(?:教育经历|项目经历|工作经历|实习经历|经历)$/u,
  /^\+?add(?:education|project|work|internship|experience)?$/iu,
];
const DEFAULT_DOM_TIMEOUT_MS = 5_000;

export interface MissingGroupInstance {
  groupId: string;
  sectionTitle: string | null;
  currentCount: number;
  requiredCount: number;
  missingCount: number;
}

export interface EnsureGroupOptions {
  groupId: string;
  targetGroupIndex: number;
  sectionTitle?: string | null;
  dryRun?: boolean;
  domTimeoutMs?: number;
  rescan?: (page: Page) => Promise<PageScanResult>;
  clickButton?: (page: Page, button: FieldCandidate) => Promise<void>;
}

export interface EnsureGroupResult {
  success: boolean;
  reason: string;
  groupId: string;
  targetGroupIndex: number;
  groupCountBefore: number;
  groupCountAfter: number;
  addedInstances: number;
  newFieldElementIds: string[];
  scanResult: PageScanResult;
}

export interface RepeatGroupExecutionOptions {
  dryRun?: boolean;
  domTimeoutMs?: number;
  rescan?: (page: Page) => Promise<PageScanResult>;
  regeneratePlan?: (scan: PageScanResult) => Promise<FillPlanEntry[]>;
  clickButton?: (page: Page, button: FieldCandidate) => Promise<void>;
}

export interface RepeatGroupExecutionResult {
  success: boolean;
  reason: string;
  scannedGroupCount: number;
  requestedGroupCount: number;
  addedInstances: number;
  filledFieldCount: number;
  verifiedCount: number;
  errors: string[];
  scanResult: PageScanResult;
  fillResults: FillResult[];
}

function normalizedButtonText(value: string | null): string {
  return (value ?? "").normalize("NFKC").replace(/[\s:：-]+/gu, "").trim();
}

export function isAllowedAddButtonLabel(label: string | null): boolean {
  const text = normalizedButtonText(label);
  if (!text || FORBIDDEN_BUTTON_PATTERN.test(text)) return false;
  return ADD_BUTTON_PATTERNS.some((pattern) => pattern.test(text));
}

export function groupInstanceCount(scan: PageScanResult, groupId: string): number {
  const fields = scan.formFields.filter((field) => field.group.groupId === groupId);
  if (fields.length === 0) return 0;
  const explicitCount = Math.max(...fields.map((field) =>
    Math.max(field.group.groupTotal, field.group.groupIndex + 1)
  ));
  const signatureCounts = new Map<string, number>();
  for (const field of fields) {
    const identity = field.label ?? field.name ?? field.placeholder;
    if (!identity) continue;
    const signature = `${field.controlHint}|${identity.normalize("NFKC").trim()}`;
    signatureCounts.set(signature, (signatureCounts.get(signature) ?? 0) + 1);
  }
  const repeatedFieldEstimate = Math.max(1, ...signatureCounts.values());
  return Math.max(explicitCount, repeatedFieldEstimate);
}

export function detectMissingGroupInstances(
  scan: PageScanResult,
  plans: FillPlanEntry[],
): MissingGroupInstance[] {
  const safePlans = plans.filter((plan) => canExecute(plan).allowed);
  const fieldsById = new Map(scan.formFields.map((field) => [field.elementId, field]));
  const occurrenceCounts = new Map<string, number>();
  for (const plan of safePlans) {
    occurrenceCounts.set(plan.elementId, (occurrenceCounts.get(plan.elementId) ?? 0) + 1);
  }

  const requiredByGroup = new Map<string, MissingGroupInstance>();
  for (const [elementId, occurrences] of occurrenceCounts) {
    const field = fieldsById.get(elementId);
    const groupId = field?.group.groupId;
    if (!field || !groupId) continue;
    const relatedPlans = safePlans.filter((plan) => plan.elementId === elementId);
    const semanticRoot = relatedPlans
      .map((plan) => plan.fieldType.split(".", 1)[0])
      .find((root) => ["education", "experience", "project"].includes(root));
    const currentCount = groupInstanceCount(scan, groupId);
    const indexedRequirement = relatedPlans
      .reduce(
        (maximum, plan) => Math.max(maximum, (plan.instanceIndex ?? -1) + 1),
        0,
      );
    const requiredCount = Math.max(
      currentCount,
      field.group.groupIndex + occurrences,
      indexedRequirement,
    );
    const existing = requiredByGroup.get(groupId);
    if (!existing || requiredCount > existing.requiredCount) {
      requiredByGroup.set(groupId, {
        groupId,
        sectionTitle: field.section.title ?? semanticRoot ?? null,
        currentCount,
        requiredCount,
        missingCount: Math.max(0, requiredCount - currentCount),
      });
    }
  }
  return [...requiredByGroup.values()].filter((group) => group.missingCount > 0);
}

function semanticTokens(groupId: string, sectionTitle: string | null): string[] {
  const text = `${groupId} ${sectionTitle ?? ""}`.normalize("NFKC").toLowerCase();
  const groups = [
    {
      markers: ["\u6559\u80b2", "education"],
      tokens: ["\u6559\u80b2", "education"],
    },
    {
      markers: ["\u9879\u76ee", "project"],
      tokens: ["\u9879\u76ee", "project"],
    },
    {
      markers: ["\u5de5\u4f5c", "\u5b9e\u4e60", "work", "internship", "experience"],
      tokens: ["\u5de5\u4f5c", "\u5b9e\u4e60", "work", "internship", "experience"],
    },
  ];
  return groups
    .filter((group) => group.markers.some((marker) => text.includes(marker)))
    .flatMap((group) => group.tokens);
}

export function selectAddButton(
  scan: PageScanResult,
  groupId: string,
  sectionTitle: string | null = null,
): FieldCandidate | null {
  const allowed = scan.buttons.filter((button) =>
    button.visible && !button.disabled &&
    isAllowedAddButtonLabel(button.label ?? button.ariaLabel ?? button.nearbyText)
  );
  if (allowed.length === 0) return null;

  const tokens = semanticTokens(groupId, sectionTitle);
  if (allowed.length === 1) {
    const button = allowed[0];
    const text = `${button.label ?? ""} ${button.ariaLabel ?? ""} ${button.nearbyText ?? ""}`
      .normalize("NFKC").toLowerCase();
    const compact = normalizedButtonText(
      button.label ?? button.ariaLabel ?? button.nearbyText,
    );
    const genericAdd = GENERIC_ADD_PATTERN.test(compact);
    if (genericAdd || tokens.some((token) => text.includes(token))) return button;
    return null;
  }

  const scored = allowed.map((button) => {
    const text = `${button.label ?? ""} ${button.ariaLabel ?? ""} ${button.nearbyText ?? ""}`
      .normalize("NFKC").toLowerCase();
    return { button, score: tokens.filter((token) => text.includes(token)).length };
  }).sort((left, right) => right.score - left.score);
  if (scored[0].score === 0) {
    const immediate = allowed.filter((button) =>
      normalizedButtonText(button.label ?? button.ariaLabel ?? button.nearbyText) === "立即添加"
    );
    if (immediate.length === 1) return immediate[0];
  }
  if (scored[0].score === 0 || scored[0].score === scored[1]?.score) return null;
  return scored[0].button;
}

function fieldFingerprint(field: FieldCandidate): string {
  return [
    field.locator.xpath ?? "",
    field.locator.css ?? "",
    field.label ?? "",
    field.placeholder ?? "",
    field.group.groupId ?? "",
    String(field.group.groupIndex),
  ].join("|");
}

async function defaultClickButton(
  page: Page,
  scan: PageScanResult,
  button: FieldCandidate,
): Promise<void> {
  const locatorInfo = scan.locatorMap[button.elementId] ?? button.locator;
  const resolved = await resolveLocator(page, locatorInfo);
  if (!resolved.found) throw new Error("add_button_not_located");
  await (resolved.locator as ReturnType<Page["locator"]>).click();
}

async function resolveSafeDomAddLocator(
  page: Page,
  groupId: string,
  sectionTitle: string | null,
): Promise<ReturnType<Page["locator"]> | null> {
  if (typeof (page as Page & { getByText?: unknown }).getByText !== "function") {
    return null;
  }
  const tokens = semanticTokens(groupId, sectionTitle);
  const exactLabels = [
    "立即添加", "+ 添加一项", "添加一项",
    "添加教育经历", "新增教育经历",
    "添加项目经历", "新增项目经历",
    "添加工作经历", "新增工作经历",
    "添加实习经历", "新增实习经历",
  ];
  const matches: ReturnType<Page["locator"]>[] = [];
  for (const label of exactLabels) {
    const candidates = page.getByText(label, { exact: true });
    const count = await candidates.count().catch(() => 0);
    for (let index = 0; index < count; index++) {
      const candidate = candidates.nth(index);
      if (!await candidate.isVisible().catch(() => false)) continue;
      const sectionMatches = await candidate.evaluate((element, expectedTokens) => {
        let current: Element | null = element;
        for (let depth = 0; current && depth < 7; depth++, current = current.parentElement) {
          const text = (current.textContent ?? "").normalize("NFKC").toLowerCase();
          if (expectedTokens.some((token) => text.includes(token))) return true;
        }
        return false;
      }, tokens).catch(() => false);
      if (sectionMatches || tokens.length === 0) matches.push(candidate);
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

async function ensureGroupInstance(
  page: Page,
  initialScan: PageScanResult,
  options: EnsureGroupOptions,
): Promise<EnsureGroupResult> {
  const rescan = options.rescan ?? parsePage;
  const dryRun = options.dryRun ?? true;
  let scan = initialScan;
  const before = groupInstanceCount(scan, options.groupId);
  const initialFingerprints = new Set(scan.formFields.map(fieldFingerprint));
  let addedInstances = 0;
  const maxAdditions = Math.min(
    5,
    Math.max(1, options.targetGroupIndex - before + 1),
  );

  if (options.targetGroupIndex < before) {
    return {
      success: true,
      reason: "group_instance_exists",
      groupId: options.groupId,
      targetGroupIndex: options.targetGroupIndex,
      groupCountBefore: before,
      groupCountAfter: before,
      addedInstances: 0,
      newFieldElementIds: [],
      scanResult: scan,
    };
  }

  if (dryRun) {
    return {
      success: true,
      reason: "dryRun mode",
      groupId: options.groupId,
      targetGroupIndex: options.targetGroupIndex,
      groupCountBefore: before,
      groupCountAfter: before,
      addedInstances: 0,
      newFieldElementIds: [],
      scanResult: scan,
    };
  }

  while (groupInstanceCount(scan, options.groupId) <= options.targetGroupIndex) {
    if (addedInstances >= maxAdditions) {
      return {
        success: false,
        reason: "group_index_not_updated",
        groupId: options.groupId,
        targetGroupIndex: options.targetGroupIndex,
        groupCountBefore: before,
        groupCountAfter: groupInstanceCount(scan, options.groupId),
        addedInstances,
        newFieldElementIds: [],
        scanResult: scan,
      };
    }
    const button = selectAddButton(
      scan,
      options.groupId,
      options.sectionTitle ?? null,
    );
    const domButton = button ? null : await resolveSafeDomAddLocator(
      page,
      options.groupId,
      options.sectionTitle ?? null,
    );
    if (!button && !domButton) {
      return {
        success: false,
        reason: "add_button_not_found_or_ambiguous",
        groupId: options.groupId,
        targetGroupIndex: options.targetGroupIndex,
        groupCountBefore: before,
        groupCountAfter: groupInstanceCount(scan, options.groupId),
        addedInstances,
        newFieldElementIds: [],
        scanResult: scan,
      };
    }

    if (button) {
      const label = button.label ?? button.ariaLabel ?? button.nearbyText;
      if (!isAllowedAddButtonLabel(label)) {
        throw new Error("unsafe_add_button_rejected");
      }
      if (options.clickButton) await options.clickButton(page, button);
      else await defaultClickButton(page, scan, button);
    } else {
      await domButton!.click();
    }
    addedInstances++;

    const previousCount = groupInstanceCount(scan, options.groupId);
    const previousFieldCount = scan.formFields.length;
    const previousFingerprints = new Set(scan.formFields.map(fieldFingerprint));
    const deadline = Date.now() + (options.domTimeoutMs ?? DEFAULT_DOM_TIMEOUT_MS);
    let updated = false;
    while (Date.now() < deadline) {
      await page.waitForTimeout(100);
      const nextScan = await rescan(page);
      if (
        groupInstanceCount(nextScan, options.groupId) > previousCount ||
        nextScan.formFields.length > previousFieldCount
      ) {
        if (
          groupInstanceCount(nextScan, options.groupId) <= previousCount &&
          nextScan.formFields.length > previousFieldCount
        ) {
          const inferredTotal = previousCount + 1;
          for (const field of nextScan.formFields) {
            if (field.group.groupId !== options.groupId) continue;
            field.group.groupTotal = Math.max(field.group.groupTotal, inferredTotal);
            if (!previousFingerprints.has(fieldFingerprint(field))) {
              field.group.groupIndex = previousCount;
            }
          }
        }
        scan = nextScan;
        updated = true;
        break;
      }
    }
    if (!updated) {
      return {
        success: false,
        reason: "dom_update_timeout",
        groupId: options.groupId,
        targetGroupIndex: options.targetGroupIndex,
        groupCountBefore: before,
        groupCountAfter: groupInstanceCount(scan, options.groupId),
        addedInstances,
        newFieldElementIds: [],
        scanResult: scan,
      };
    }
  }

  const newFieldElementIds = scan.formFields
    .filter((field) => !initialFingerprints.has(fieldFingerprint(field)))
    .map((field) => field.elementId);
  return {
    success: true,
    reason: "group_instance_added",
    groupId: options.groupId,
    targetGroupIndex: options.targetGroupIndex,
    groupCountBefore: before,
    groupCountAfter: groupInstanceCount(scan, options.groupId),
    addedInstances,
    newFieldElementIds,
    scanResult: scan,
  };
}

async function execute(
  page: Page,
  initialScan: PageScanResult,
  initialPlans: FillPlanEntry[],
  options: RepeatGroupExecutionOptions = {},
): Promise<RepeatGroupExecutionResult> {
  const missingGroups = detectMissingGroupInstances(initialScan, initialPlans);
  let scan = initialScan;
  let addedInstances = 0;
  const errors: string[] = [];
  const originalFingerprints = new Set(initialScan.formFields.map(fieldFingerprint));

  for (const missing of missingGroups) {
    const ensured = await ensureGroupInstance(page, scan, {
      groupId: missing.groupId,
      targetGroupIndex: missing.requiredCount - 1,
      sectionTitle: missing.sectionTitle,
      dryRun: options.dryRun ?? true,
      domTimeoutMs: options.domTimeoutMs,
      rescan: options.rescan,
      clickButton: options.clickButton,
    });
    scan = ensured.scanResult;
    addedInstances += ensured.addedInstances;
    if (!ensured.success) errors.push(`${missing.groupId}: ${ensured.reason}`);
  }

  let fillResults: FillResult[] = [];
  if (addedInstances > 0 && errors.length === 0) {
    const regenerate = options.regeneratePlan ?? (async (currentScan) =>
      (await generateFillPlan(currentScan)).fillPlans
    );
    const refreshedPlans = await regenerate(scan);
    const newIds = new Set(
      scan.formFields
        .filter((field) => !originalFingerprints.has(fieldFingerprint(field)))
        .map((field) => field.elementId),
    );
    let newFieldPlans = refreshedPlans;
    if (
      newFieldPlans.length === 0 && newIds.size > 0 &&
      options.regeneratePlan === undefined
    ) {
      const newFields = scan.formFields.filter((field) => newIds.has(field.elementId));
      const targetedScan: PageScanResult = {
        ...scan,
        formFields: newFields,
        buttons: [],
        missingFields: [],
        locatorMap: Object.fromEntries(
          newFields
            .filter((field) => scan.locatorMap[field.elementId])
            .map((field) => [field.elementId, scan.locatorMap[field.elementId]]),
        ),
      };
      for (let attempt = 0; attempt < 2 && newFieldPlans.length === 0; attempt++) {
        newFieldPlans = (await generateFillPlan(targetedScan)).fillPlans;
      }
    }
    fillResults = await executeFillPlan(
      page,
      newFieldPlans,
      scan.locatorMap,
      { dryRun: options.dryRun ?? true },
    );
  }

  return {
    success: errors.length === 0,
    reason: errors.length === 0 ? "repeat_groups_processed" : "repeat_group_failed",
    scannedGroupCount: new Set(
      initialScan.formFields.map((field) => field.group.groupId).filter(Boolean),
    ).size,
    requestedGroupCount: missingGroups.length,
    addedInstances,
    filledFieldCount: fillResults.filter((result) => result.executed).length,
    verifiedCount: fillResults.filter((result) => result.executed && result.verified).length,
    errors,
    scanResult: scan,
    fillResults,
  };
}

export const repeatGroupHandler = {
  ensureGroupInstance,
  execute,
};
