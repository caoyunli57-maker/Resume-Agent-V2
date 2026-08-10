import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { generateFillPlan, type FillPlanEntry } from "../../api/server-client.js";
import { detectLoginState } from "../auth-detector.js";
import { closeBrowser, openPage } from "../browser-manager.js";
import { parsePage } from "../page-parser.js";
import { config } from "../../config/config.js";
import { executeFillPlan } from "./fill-executor.js";
import { resolveLocator } from "./locator-resolver.js";
import { normalizeDate, type DateControlHint } from "./date-normalizer.js";

const DATE_HINTS = new Set(["date_picker", "month_picker"]);
const WAIT_MS = 10 * 60_000;

function latestPage(context: BrowserContext, fallback: Page): Page {
  return context.pages().filter((page) => !page.isClosed()).at(-1) ?? fallback;
}

function safePageUrl(raw: string): string {
  const url = new URL(raw);
  return `${url.origin}${url.pathname}`;
}

function countReasons(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

async function waitForDatePage(context: BrowserContext, initial: Page): Promise<Page> {
  const deadline = Date.now() + WAIT_MS;
  let page = initial;
  console.log("请登录并进入简历编辑/职位申请页面；检测到日期控件后自动继续。");
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    page = latestPage(context, page);
    if (page.isClosed()) continue;
    const auth = await detectLoginState(page);
    if (!auth.authenticated) continue;
    const isResumePage = /(resume|apply|application|candidate|personal)/iu.test(page.url());
    const count = await page.locator(
      'input[type="date"], input[type="month"], .el-date-editor, .ant-picker',
    ).count().catch(() => 0);
    if (isResumePage && count > 0) {
      console.log(`[phase5.2] 检测到 ${count} 个日期控件，开始扫描`);
      return page;
    }
  }
  throw new Error("等待真实简历日期页面超时");
}

async function currentValuePlans(
  page: Page,
  scan: Awaited<ReturnType<typeof parsePage>>,
): Promise<FillPlanEntry[]> {
  const plans: FillPlanEntry[] = [];
  for (const field of scan.formFields) {
    const controlHint: DateControlHint | null = DATE_HINTS.has(field.controlHint)
      ? field.controlHint as DateControlHint
      : field.type === "date"
        ? "date_picker"
        : field.type === "month"
          ? "month_picker"
          : null;
    if (!controlHint) continue;
    const info = scan.locatorMap[field.elementId];
    if (!info) continue;
    const resolved = await resolveLocator(page, info);
    if (!resolved.found) continue;
    const locator = resolved.locator as ReturnType<Page["locator"]>;
    const actual = await locator.evaluate((element) =>
      element instanceof HTMLInputElement ? element.value : ""
    ).catch(() => "");
    const normalized = normalizeDate(actual, controlHint);
    if (!normalized.success) continue;
    plans.push({
      elementId: field.elementId,
      fieldLabel: field.label ?? "date validation",
      fieldType: "validation.current_date",
      suggestedValue: normalized.value,
      controlHint,
      confidence: 1,
    });
  }
  return plans;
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
  page = await waitForDatePage(context, page);

  const scan = await parsePage(page);
  const dateFields = scan.formFields.filter((field) => DATE_HINTS.has(field.controlHint));
  const detectedDateFields = scan.formFields.filter((field) =>
    DATE_HINTS.has(field.controlHint) || field.type === "date" || field.type === "month"
  );
  const response = await generateFillPlan(scan);
  const serverPlans = response.fillPlans.filter((entry) => DATE_HINTS.has(entry.controlHint));
  const plans = serverPlans.length > 0 || !reselectCurrent
    ? serverPlans
    : await currentValuePlans(page, scan);

  const dryRun = await executeFillPlan(page, plans, scan.locatorMap, { dryRun: true });
  const results = execute
    ? await executeFillPlan(page, plans, scan.locatorMap, { dryRun: false })
    : [];
  const verified = results.filter((result) => result.executed && result.verified).length;
  const failures = results
    .filter((result) => !result.verified)
    .map((result) => result.skipReason ?? "verification_failed");

  const report = {
    timestamp: new Date().toISOString(),
    page: safePageUrl(page.url()),
    fieldCount: scan.formFields.length,
    dateFieldCount: dateFields.length,
    detectedDateControlCount: detectedDateFields.length,
    dateControlHints: countReasons(detectedDateFields.map((field) =>
      DATE_HINTS.has(field.controlHint) ? field.controlHint : `native_${field.type}`
    )),
    serverPlanCount: serverPlans.length,
    planCount: plans.length,
    validationMode: serverPlans.length > 0
      ? "server_fill_plan"
      : reselectCurrent
        ? "current_value_reselection"
        : "none",
    dryRunCount: dryRun.filter((result) => !result.executed).length,
    executionCount: results.filter((result) => result.executed).length,
    verifiedCount: verified,
    failedCount: results.length - verified,
    failureReasons: countReasons(failures),
    duration: Date.now() - startedAt,
    safety: {
      autoLogin: false,
      captchaBypass: false,
      submitClicked: false,
      valuesStored: false,
    },
  };

  mkdirSync(config.debug.outputDir, { recursive: true });
  const output = join(config.debug.outputDir, "date-phase5.2-report.json");
  writeFileSync(output, JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
  console.log(`[phase5.2] report: ${output}`);
}

main()
  .catch((error) => {
    console.error(`[phase5.2] failed: ${(error as Error).message}`);
    process.exitCode = 1;
  })
  .finally(closeBrowser);
