import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { generateFillPlan } from "../../api/server-client.js";
import { closeBrowser, openPage } from "../browser-manager.js";
import { detectLoginState } from "../auth-detector.js";
import { parsePage } from "../page-parser.js";
import { config } from "../../config/config.js";
import { executeFillPlan } from "./fill-executor.js";
import { resolveLocator } from "./locator-resolver.js";
import type { FillPlanEntry } from "../../api/server-client.js";

const DROPDOWN_HINTS = new Set(["dropdown", "select", "combobox"]);
const LOGIN_WAIT_MS = 5 * 60_000;
const FORM_WAIT_MS = 10 * 60_000;

function safePageUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  return `${url.origin}${url.pathname}`;
}

function countReasons(reasons: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const reason of reasons) counts[reason] = (counts[reason] ?? 0) + 1;
  return counts;
}

async function buildCurrentValueValidationPlans(
  page: Page,
  scan: Awaited<ReturnType<typeof parsePage>>,
): Promise<FillPlanEntry[]> {
  const plans: FillPlanEntry[] = [];
  for (const field of scan.formFields) {
    if (!DROPDOWN_HINTS.has(field.controlHint)) continue;
    const info = scan.locatorMap[field.elementId];
    if (!info) continue;
    const resolved = await resolveLocator(page, info);
    if (!resolved.found) continue;
    const locator = resolved.locator as ReturnType<Page["locator"]>;
    const currentText = await locator.evaluate((element) => {
      if (element instanceof HTMLSelectElement) {
        return element.selectedIndex > 0
          ? element.selectedOptions[0]?.textContent?.trim() ?? ""
          : "";
      }
      return element.textContent?.trim() ?? "";
    }).catch(() => "");
    if (!currentText || /(请选择|please\s+select)/iu.test(currentText)) continue;
    plans.push({
      elementId: field.elementId,
      fieldLabel: field.label ?? "dropdown validation",
      fieldType: "validation.current_value",
      suggestedValue: currentText,
      controlHint: field.controlHint,
      confidence: 1,
    });
  }
  return plans;
}

function latestPage(context: BrowserContext, fallback: Page): Page {
  const pages = context.pages().filter((candidate) => !candidate.isClosed());
  return pages.at(-1) ?? fallback;
}

async function waitForManualLogin(
  context: BrowserContext,
  initialPage: Page,
): Promise<Page> {
  const deadline = Date.now() + LOGIN_WAIT_MS;
  let page = latestPage(context, initialPage);
  let state = await detectLoginState(page);
  if (state.authenticated) return page;

  console.log("请在 Chrome 中手动完成微信登录；程序不会读取密码或处理验证码。");
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    page = latestPage(context, page);
    if (page.isClosed()) continue;
    state = await detectLoginState(page);
    if (state.authenticated) {
      console.log("[phase5.1] 检测到登录完成，继续真实验证");
      await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
      await page.waitForTimeout(1_500);
      return page;
    }
  }
  throw new Error(`等待手动微信登录超时: ${state.reason}`);
}

async function waitForDropdownPage(
  context: BrowserContext,
  initialPage: Page,
): Promise<Page> {
  const selector = "select, .el-select, .ant-select, [role='combobox']";
  const deadline = Date.now() + FORM_WAIT_MS;
  let page = initialPage;
  console.log("请进入简历编辑/职位申请页面；检测到可见下拉控件后自动继续。");

  while (Date.now() < deadline) {
    page = latestPage(context, page);
    if (page.isClosed()) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      continue;
    }
    const isResumePage = /(resume|apply|application|candidate|personal)/iu.test(page.url());
    const visibleCount = await page.locator(selector).evaluateAll((elements) =>
      elements.filter((element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" &&
          rect.width > 0 && rect.height > 0;
      }).length,
    ).catch(() => 0);
    if (isResumePage && visibleCount > 0) {
      console.log(`[phase5.1] 检测到 ${visibleCount} 个可见下拉控件，开始扫描`);
      return page;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }

  throw new Error("等待简历页面下拉控件超时");
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const targetUrl = process.argv.find((arg) => arg.startsWith("https://"));
  const execute = process.argv.includes("--execute");
  const reselectCurrent = process.argv.includes("--reselect-current");
  if (!targetUrl) throw new Error("请传入真实招聘网站 URL");

  const health = await fetch(`${config.server.baseUrl}/health`);
  if (!health.ok) throw new Error(`server health failed: HTTP ${health.status}`);

  let page = await openPage(targetUrl);
  const context = page.context();
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1_500);

  page = await waitForManualLogin(context, page);
  page = await waitForDropdownPage(context, page);

  const scan = await parsePage(page);
  const dropdownFields = scan.formFields.filter((field) =>
    DROPDOWN_HINTS.has(field.controlHint),
  );
  const response = await generateFillPlan(scan);
  const serverDropdownPlans = response.fillPlans.filter((entry) =>
    DROPDOWN_HINTS.has(entry.controlHint),
  );
  const dropdownPlans = serverDropdownPlans.length > 0 || !reselectCurrent
    ? serverDropdownPlans
    : await buildCurrentValueValidationPlans(page, scan);

  const dryRunResults = await executeFillPlan(
    page,
    dropdownPlans,
    scan.locatorMap,
    { dryRun: true },
  );

  const results = execute
    ? await executeFillPlan(page, dropdownPlans, scan.locatorMap, { dryRun: false })
    : [];
  const successCount = results.filter((result) => result.executed && result.verified).length;
  const failureReasons = results
    .filter((result) => !result.verified)
    .map((result) => result.skipReason ?? "verification_failed");

  const report = {
    timestamp: new Date().toISOString(),
    page: safePageUrl(page.url()),
    fieldCount: scan.formFields.length,
    supportedDropdownCount: dropdownFields.length,
    dropdownControlHints: countReasons(
      dropdownFields.map((field) => field.controlHint),
    ),
    dropdownFields: dropdownFields.map((field) => ({
      elementId: field.elementId,
      label: field.label ?? "",
      controlHint: field.controlHint,
    })),
    plannedDropdownCount: dropdownPlans.length,
    serverPlannedDropdownCount: serverDropdownPlans.length,
    validationMode: serverDropdownPlans.length > 0
      ? "server_fill_plan"
      : reselectCurrent
        ? "current_value_reselection"
        : "none",
    plannedFieldTypes: dropdownPlans.map((entry) => entry.fieldType),
    dryRunCount: dryRunResults.filter((result) => !result.executed).length,
    executionEnabled: execute,
    attemptedSelectionCount: results.filter((result) => result.executed).length,
    successSelectionCount: successCount,
    failedSelectionCount: results.length - successCount,
    failureReasons: countReasons(failureReasons),
    duration: Date.now() - startedAt,
    safety: {
      autoLogin: false,
      captchaBypass: false,
      submitClicked: false,
      valuesStored: false,
    },
  };

  mkdirSync(config.debug.outputDir, { recursive: true });
  const outputPath = join(config.debug.outputDir, "dropdown-phase5.1-report.json");
  writeFileSync(outputPath, JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
  console.log(`[phase5.1] report: ${outputPath}`);
}

main()
  .catch((error) => {
    console.error(`[phase5.1] failed: ${(error as Error).message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeBrowser();
  });
