import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { generateFillPlan } from "../api/server-client.js";
import { detectLoginState } from "../browser/auth-detector.js";
import { closeBrowser, openPage } from "../browser/browser-manager.js";
import { parsePage, type PageScanResult } from "../browser/page-parser.js";
import {
  detectMissingGroupInstances,
  isAllowedAddButtonLabel,
  repeatGroupHandler,
} from "../browser/fill/repeat-group-handler.js";
import { resolveLocator } from "../browser/fill/locator-resolver.js";
import { config } from "../config/config.js";
import { executeFillPlan } from "../browser/fill/fill-executor.js";
import { normalizeText } from "../browser/fill/dropdown-handler.js";
import type { FieldCandidate, LocatorInfo } from "../browser/page-parser.js";

const WAIT_MS = 10 * 60_000;
const ARRAY_ROOTS = new Set(["education", "experience", "project"]);

function latestPage(context: BrowserContext, fallback: Page): Page {
  return context.pages().filter((page) => !page.isClosed()).at(-1) ?? fallback;
}

function safePageUrl(raw: string): string {
  const url = new URL(raw);
  return `${url.origin}${url.pathname}`;
}

function arrayRoot(fieldType: string): string | null {
  const root = fieldType.split(".", 1)[0];
  return ARRAY_ROOTS.has(root) ? root : null;
}

async function directLocator(page: Page, info: LocatorInfo): Promise<ReturnType<Page["locator"]> | null> {
  const candidates = [
    info.id ? page.locator(`[id=${JSON.stringify(info.id)}]`) : null,
    info.css ? page.locator(info.css) : null,
    info.xpath ? page.locator(`xpath=${info.xpath}`) : null,
  ];
  for (const candidate of candidates) {
    if (candidate && await candidate.count().catch(() => 0) === 1) return candidate;
  }
  return null;
}

async function findComboboxMirrorByOptions(
  page: Page,
  scan: PageScanResult,
  sourceElementId: string,
): Promise<FieldCandidate | null> {
  const sourceInfo = scan.locatorMap[sourceElementId];
  if (!sourceInfo) return null;
  const source = await directLocator(page, sourceInfo);
  if (!source) return null;
  const sourceOptions = (await source.locator("option").allTextContents().catch(() => []))
    .map(normalizeText).filter(Boolean);
  if (sourceOptions.length === 0) return null;

  let best: { field: FieldCandidate; score: number } | null = null;
  for (const field of scan.formFields.filter((candidate) =>
    candidate.controlHint === "combobox" && candidate.group.groupIndex === 1
  )) {
    const info = scan.locatorMap[field.elementId];
    if (!info) continue;
    const locator = await directLocator(page, info);
    if (!locator) continue;
    await locator.click().catch(() => {});
    const options = page.locator('[role="option"]:visible:not([aria-disabled="true"])');
    const visible = await options.first().waitFor({ state: "visible", timeout: 2_000 })
      .then(() => true).catch(() => false);
    const texts = visible
      ? (await options.allTextContents()).map(normalizeText).filter(Boolean)
      : [];
    await page.keyboard.press("Escape").catch(() => {});
    const score = texts.filter((text) => sourceOptions.some((sourceText) =>
      text === sourceText || text.includes(sourceText) || sourceText.includes(text)
    )).length;
    if (score > 0 && (!best || score > best.score)) best = { field, score };
  }
  return best?.field ?? null;
}

async function waitForRepeatForm(
  context: BrowserContext,
  initialPage: Page,
): Promise<{ page: Page; scan: PageScanResult }> {
  const deadline = Date.now() + WAIT_MS;
  let page = initialPage;
  let loginNoticeShown = false;
  console.log(
    "请手动登录并打开教育经历、项目经历或工作经历页面；检测到安全的新增经历按钮后将继续。",
  );

  while (Date.now() < deadline) {
    page = latestPage(context, page);
    if (page.isClosed()) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      continue;
    }
    const auth = await detectLoginState(page);
    if (!auth.authenticated) {
      if (!loginNoticeShown) {
        console.log("请手动完成微信登录，登录完成后继续");
        loginNoticeShown = true;
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      continue;
    }

    const scan = await parsePage(page).catch(() => null);
    const safeButtons = scan?.buttons.filter((button) =>
      button.visible && !button.disabled &&
      isAllowedAddButtonLabel(button.label ?? button.ariaLabel ?? button.nearbyText)
    ) ?? [];
    const directEmptyAddVisible = await page.getByText("立即添加", { exact: true })
      .isVisible().catch(() => false) ||
      await page.getByText("+ 添加一项", { exact: true }).isVisible().catch(() => false);
    if (scan && (safeButtons.length > 0 || directEmptyAddVisible)) {
      console.log(
        `[phase6] 页面就绪: ${scan.formFields.length} fields, ${safeButtons.length} safe add buttons`,
      );
      return { page, scan };
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error("等待包含新增经历按钮的真实招聘表单超时");
}

async function inferRepeatRoot(
  page: Page,
  scan: PageScanResult,
): Promise<"education" | "experience" | "project" | null> {
  for (const button of scan.buttons) {
    if (!isAllowedAddButtonLabel(button.label ?? button.ariaLabel ?? button.nearbyText)) continue;
    const info = scan.locatorMap[button.elementId] ?? button.locator;
    const resolved = await resolveLocator(page, info);
    if (!resolved.found) continue;
    const root = await (resolved.locator as ReturnType<Page["locator"]>).evaluate((element) => {
      let current: Element | null = element;
      for (let depth = 0; current && depth < 7; depth++, current = current.parentElement) {
        const text = (current.textContent ?? "").normalize("NFKC").toLowerCase();
        if (text.includes("教育经历") || text.includes("education")) return "education";
        if (text.includes("项目经历") || text.includes("project")) return "project";
        if (
          text.includes("工作经历") || text.includes("实习经历") ||
          text.includes("work experience") || text.includes("internship")
        ) return "experience";
      }
      return null;
    }).catch(() => null);
    if (root) return root;
  }
  return null;
}

async function bootstrapEmptyRepeatGroup(
  page: Page,
  initialScan: PageScanResult,
): Promise<{ scan: PageScanResult; root: string; added: number }> {
  const immediate = page.getByText("立即添加", { exact: true });
  const headerAdd = page.getByText("+ 添加一项", { exact: true });
  const direct = await immediate.isVisible().catch(() => false) ? immediate : headerAdd;
  const directVisible = await direct.isVisible().catch(() => false);
  if (!directVisible) {
    return { scan: initialScan, root: "existing", added: 0 };
  }
  const context = await direct.evaluate((element) => {
    let current: Element | null = element;
    for (let depth = 0; current && depth < 7; depth++, current = current.parentElement) {
      const text = (current.textContent ?? "").normalize("NFKC");
      const root = text.includes("教育经历")
        ? "education"
        : text.includes("项目经历")
          ? "project"
          : text.includes("工作经历") || text.includes("实习经历")
            ? "experience"
            : null;
      if (root) return { root, empty: text.includes("暂无数据") };
    }
    return { root: null, empty: false };
  });
  const root = context.root ?? await inferRepeatRoot(page, initialScan);
  if (!root) throw new Error("empty_repeat_section_not_identified");
  if (!context.empty) return { scan: initialScan, root, added: 0 };
  await direct.click();

  const baselineFieldCount = initialScan.formFields.length;
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(200);
    const scan = await parsePage(page);
    if (scan.formFields.length > baselineFieldCount) return { scan, root, added: 1 };
  }
  throw new Error("empty_repeat_dom_update_timeout");
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const targetUrl = process.argv.find((arg) => arg.startsWith("https://")) ??
    "https://recruit.inovance.com/";
  const execute = process.argv.includes("--execute");

  const health = await fetch(`${config.server.baseUrl}/health`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!health.ok) throw new Error(`server health failed: HTTP ${health.status}`);

  let page = await openPage(targetUrl);
  const context = page.context();
  const ready = await waitForRepeatForm(context, page);
  page = ready.page;
  const initialScan = ready.scan;
  const bootstrap = await bootstrapEmptyRepeatGroup(page, initialScan);
  const scan = bootstrap.scan;

  const response = await generateFillPlan(scan);
  const arrayPlans = response.fillPlans.filter((plan) => arrayRoot(plan.fieldType));
  const missing = detectMissingGroupInstances(scan, arrayPlans);

  const requiredInstances: Record<string, number> = {};
  for (const plan of arrayPlans) {
    const root = arrayRoot(plan.fieldType);
    if (!root) continue;
    requiredInstances[root] = Math.max(
      requiredInstances[root] ?? 0,
      (plan.instanceIndex ?? 0) + 1,
    );
  }

  const basePlans = arrayPlans.filter((plan, index, plans) =>
    (plan.instanceIndex ?? 0) === 0 &&
    plans.findIndex((candidate) => candidate.elementId === plan.elementId) === index
  );
  const baseResults = execute
    ? await executeFillPlan(page, basePlans, scan.locatorMap, { dryRun: false })
    : [];
  const repeatResult = execute
    ? await repeatGroupHandler.execute(page, scan, arrayPlans, { dryRun: false })
    : null;
  const finalScan = repeatResult?.scanResult ?? scan;
  let comboboxMirrorResults: Awaited<ReturnType<typeof executeFillPlan>> = [];
  if (
    execute &&
    !(repeatResult?.fillResults ?? []).some((result) => result.strategy === "combobox")
  ) {
    const degreePlan = arrayPlans.find((plan) =>
      plan.fieldType === "education.degree" && plan.instanceIndex === 1
    );
    const targetMirror = degreePlan
      ? await findComboboxMirrorByOptions(page, finalScan, degreePlan.elementId)
      : null;
    if (degreePlan && targetMirror) {
      const targetInfo = finalScan.locatorMap[targetMirror.elementId];
      const directTargetMap = targetInfo ? {
        [targetMirror.elementId]: {
          ...targetInfo,
          name: null,
          label: null,
          placeholder: null,
          ariaLabel: null,
        },
      } : finalScan.locatorMap;
      comboboxMirrorResults = await executeFillPlan(
        page,
        [{
          ...degreePlan,
          elementId: targetMirror.elementId,
          fieldLabel: targetMirror.label ?? degreePlan.fieldLabel,
          controlHint: "combobox",
        }],
        directTargetMap,
        { dryRun: false },
      );
    }
  }
  const allResults = [
    ...baseResults,
    ...(repeatResult?.fillResults ?? []),
    ...comboboxMirrorResults,
  ];
  const report = {
    timestamp: new Date().toISOString(),
    page: safePageUrl(page.url()),
    executionEnabled: execute,
    scannedGroupCount: new Set(
      scan.formFields.map((field) => field.group.groupId).filter(Boolean),
    ).size,
    initialFieldCount: initialScan.formFields.length,
    finalFieldCount: finalScan.formFields.length,
    newFieldCount: Math.max(0, finalScan.formFields.length - initialScan.formFields.length),
    bootstrapRoot: bootstrap.root,
    bootstrapAddedInstances: bootstrap.added,
    arrayPlanCount: arrayPlans.length,
    requiredInstances,
    missingGroupCount: missing.length,
    plannedAddCount: missing.reduce((total, group) => total + group.missingCount, 0),
    addedInstances: bootstrap.added + (repeatResult?.addedInstances ?? 0),
    filledFieldCount: baseResults.filter((result) => result.executed).length +
      (repeatResult?.filledFieldCount ?? 0),
    verifiedCount: baseResults.filter((result) => result.executed && result.verified).length +
      (repeatResult?.verifiedCount ?? 0),
    baseFilledFieldCount: baseResults.filter((result) => result.executed).length,
    baseVerifiedCount: baseResults.filter((result) => result.executed && result.verified).length,
    repeatFilledFieldCount: repeatResult?.filledFieldCount ?? 0,
    repeatVerifiedCount: repeatResult?.verifiedCount ?? 0,
    errors: repeatResult?.errors ?? [],
    duration: Date.now() - startedAt,
    safety: {
      autoLogin: false,
      captchaBypass: false,
      saveClicked: false,
      submitClicked: false,
      nextClicked: false,
      valuesStored: false,
    },
  };

  mkdirSync(config.debug.outputDir, { recursive: true });
  const output = join(config.debug.outputDir, "resume-array-phase6-report.json");
  writeFileSync(output, JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
  console.log(`[phase6] report: ${output}`);

  const comboboxResults = allResults.filter((result) => result.strategy === "combobox");
  const failureReasons: Record<string, number> = {};
  for (const result of comboboxResults.filter((item) => !item.verified)) {
    const reason = result.skipReason ?? "verification_failed";
    failureReasons[reason] = (failureReasons[reason] ?? 0) + 1;
  }
  const comboboxReport = {
    timestamp: report.timestamp,
    page: report.page,
    fieldCount: finalScan.formFields.length,
    comboboxCount: finalScan.formFields.filter((field) => field.controlHint === "combobox").length,
    fillPlanCount: arrayPlans.filter((plan) => plan.controlHint === "combobox").length +
      (repeatResult?.fillResults.length ?? 0) + comboboxMirrorResults.length,
    actualSelectionCount: comboboxResults.filter((result) => result.executed).length,
    verifiedCount: comboboxResults.filter((result) => result.executed && result.verified).length,
    failureReasons,
    duration: report.duration,
    safety: report.safety,
  };
  const comboboxOutput = join(config.debug.outputDir, "combobox-phase7-report.json");
  writeFileSync(comboboxOutput, JSON.stringify(comboboxReport, null, 2), "utf8");
  console.log(JSON.stringify(comboboxReport, null, 2));
  console.log(`[phase7] report: ${comboboxOutput}`);
}

main()
  .catch((error) => {
    console.error(`[phase6] failed: ${(error as Error).message}`);
    process.exitCode = 1;
  })
  .finally(closeBrowser);
