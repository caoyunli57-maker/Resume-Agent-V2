import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { generateFillPlan, type FillPlanEntry } from "../api/server-client.js";
import { detectLoginState } from "../browser/auth-detector.js";
import { closeBrowser, openPage } from "../browser/browser-manager.js";
import { executeFillPlan } from "../browser/fill/fill-executor.js";
import { parsePage, type PageScanResult } from "../browser/page-parser.js";
import { config } from "../config/config.js";
import { fileConfig, isFileFieldType } from "../config/file-config.js";

const WAIT_MS = 10 * 60_000;

function latestPage(context: BrowserContext, fallback: Page): Page {
  return context.pages().filter((page) => !page.isClosed()).at(-1) ?? fallback;
}

function safePageUrl(raw: string): string {
  const url = new URL(raw);
  return `${url.origin}${url.pathname}`;
}

async function waitForFilePage(
  context: BrowserContext,
  initialPage: Page,
): Promise<{ page: Page; scan: PageScanResult }> {
  const deadline = Date.now() + WAIT_MS;
  let page = initialPage;
  console.log("请手动登录并进入包含简历附件上传区域的申请页面。");
  while (Date.now() < deadline) {
    page = latestPage(context, page);
    if (page.isClosed()) continue;
    const auth = await detectLoginState(page);
    if (!auth.authenticated) {
      await page.waitForTimeout(1_000);
      continue;
    }
    const inputCount = await page.locator('input[type="file"]').count().catch(() => 0);
    if (inputCount > 0) {
      const scan = await parsePage(page);
      return { page, scan: await registerDomFileInputs(page, scan) };
    }
    await page.waitForTimeout(1_000);
  }
  throw new Error("等待文件上传页面超时");
}

async function registerDomFileInputs(
  page: Page,
  scan: PageScanResult,
): Promise<PageScanResult> {
  const knownSelectors = new Set(
    scan.formFields.filter((field) => field.type === "file").map((field) => field.locator.css),
  );
  const inputs = page.locator('input[type="file"]');
  const count = await inputs.count();
  for (let index = 0; index < count; index++) {
    const input = inputs.nth(index);
    const id = await input.getAttribute("id");
    const css = id ? `[id=${JSON.stringify(id)}]` : count === 1 ? 'input[type="file"]' : null;
    if (!css || knownSelectors.has(css)) continue;
    const elementId = `dom-file-${index + 1}`;
    const locator = {
      id,
      name: await input.getAttribute("name"),
      testId: await input.getAttribute("data-testid"),
      ariaLabel: await input.getAttribute("aria-label"),
      placeholder: null,
      label: null,
      css,
      xpath: null,
    };
    scan.formFields.push({
      elementId,
      tag: "input",
      type: "file",
      label: null,
      placeholder: null,
      name: locator.name,
      id,
      ariaLabel: locator.ariaLabel,
      role: null,
      required: false,
      visible: await input.isVisible().catch(() => false),
      disabled: await input.isDisabled().catch(() => false),
      readonly: false,
      nearbyText: null,
      options: null,
      controlHint: "text",
      locator,
      frame: { isInFrame: false, frameUrl: null, frameName: null, frameIndex: 0 },
      section: { title: null, index: 0 },
      group: { groupId: null, groupIndex: 0, groupTotal: 1 },
      formItem: null,
    });
    scan.locatorMap[elementId] = locator;
  }
  return scan;
}

function configuredFallbackPlan(scan: PageScanResult): FillPlanEntry[] {
  const fields = scan.formFields.filter((field) => field.type === "file");
  if (fields.length !== 1 || !fileConfig.resumeFile) return [];
  const field = fields[0];
  return [{
    elementId: field.elementId,
    fieldLabel: field.label ?? "resume upload",
    fieldType: "resume.file",
    suggestedValue: "configured",
    controlHint: "file",
    confidence: 1,
  }];
}

async function waitForUserConfirmation(marker: string): Promise<boolean> {
  const deadline = Date.now() + WAIT_MS;
  console.log("文件已选择并验证。请检查页面，确认无误后在对话中回复“确认”。");
  while (Date.now() < deadline) {
    if (existsSync(marker)) return true;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return false;
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const targetUrl = process.argv.find((arg) => arg.startsWith("https://")) ??
    "https://recruit.inovance.com/";
  if (!fileConfig.resumeFile || !existsSync(fileConfig.resumeFile)) {
    throw new Error("RESUME_FILE_PATH 未配置或文件不存在");
  }

  const health = await fetch(`${config.server.baseUrl}/health`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!health.ok) throw new Error(`server health failed: HTTP ${health.status}`);

  let page = await openPage(targetUrl);
  const context = page.context();
  const ready = await waitForFilePage(context, page);
  page = ready.page;
  const scan = ready.scan;
  const fileFields = scan.formFields.filter((field) => field.type === "file");
  const response = await generateFillPlan(scan);
  const serverPlans = response.fillPlans.filter((plan) => isFileFieldType(plan.fieldType));
  const plans = serverPlans.length > 0 ? serverPlans : configuredFallbackPlan(scan);
  const results = await executeFillPlan(page, plans, scan.locatorMap, { dryRun: false });

  mkdirSync(config.debug.outputDir, { recursive: true });
  const marker = join(config.debug.outputDir, "file-upload-phase8.confirm");
  if (existsSync(marker)) unlinkSync(marker);
  const reportPath = join(config.debug.outputDir, "file-upload-phase8-report.json");
  const buildReport = (confirmed: boolean) => ({
    timestamp: new Date().toISOString(),
    page: safePageUrl(page.url()),
    fileFieldCount: fileFields.length,
    filePlanCount: plans.length,
    serverFilePlanCount: serverPlans.length,
    planSource: serverPlans.length > 0 ? "server" : "configured_single_file_input",
    setInputFilesCount: results.filter((result) => result.executed).length,
    verifiedCount: results.filter((result) => result.executed && result.verified).length,
    skipCount: results.filter((result) => !result.executed).length,
    userConfirmed: confirmed,
    duration: Date.now() - startedAt,
    safety: {
      configuredFileOnly: true,
      pathStored: false,
      fileNameStored: false,
      saveClicked: false,
      submitClicked: false,
      nextClicked: false,
    },
  });
  writeFileSync(reportPath, JSON.stringify(buildReport(false), null, 2), "utf8");

  const confirmed = results.some((result) => result.executed && result.verified)
    ? await waitForUserConfirmation(marker)
    : false;
  if (existsSync(marker)) unlinkSync(marker);
  const report = buildReport(confirmed);
  writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify(report, null, 2));
  console.log(`[phase8] report: ${reportPath}`);
}

main()
  .catch((error) => {
    console.error(`[phase8] failed: ${(error as Error).message}`);
    process.exitCode = 1;
  })
  .finally(closeBrowser);
