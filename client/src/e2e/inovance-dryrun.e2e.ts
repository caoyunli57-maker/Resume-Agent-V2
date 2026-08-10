import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateFillPlan } from "../api/server-client.js";
import { closeBrowser, launchBrowser, openPage } from "../browser/browser-manager.js";
import { executeFillPlan } from "../browser/fill/fill-executor.js";
import { parsePage } from "../browser/page-parser.js";
import { detectLoginState } from "../browser/auth-detector.js";
import { config } from "../config/config.js";

async function main(): Promise<void> {
  const startedAt = Date.now();
  const targetUrl = process.argv[2];
  if (!targetUrl?.startsWith("https://recruit.inovance.com/")) {
    throw new Error("A recruit.inovance.com application URL is required.");
  }

  const health = await fetch(`${config.server.baseUrl}/health`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!health.ok) throw new Error(`Server health check failed: HTTP ${health.status}`);

  await launchBrowser();
  const page = await openPage(targetUrl);
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(3_000);

  const auth = await detectLoginState(page);
  let scan = await parsePage(page);
  const readyDeadline = Date.now() + 240_000;
  while (scan.formFields.length < 5 && Date.now() < readyDeadline) {
    console.log(
      `[inovance-e2e] waiting for full application form; fields=${scan.formFields.length}`,
    );
    await page.waitForTimeout(3_000);
    scan = await parsePage(page);
  }
  if (scan.formFields.length < 5) {
    throw new Error(`Full application form not found; auth state: ${auth.reason}`);
  }
  const response = await generateFillPlan(scan);
  const namePlan = response.fillPlans.find((entry) => entry.fieldType === "basic.name");
  const profileResponse = await fetch(`${config.server.baseUrl}/profile/basic`);
  if (!profileResponse.ok) throw new Error("Unable to verify Profile API data.");
  const profile = (await profileResponse.json()) as { name?: unknown };
  const nameMatchesProfile =
    typeof profile.name === "string" && namePlan?.suggestedValue === profile.name;

  const results = await executeFillPlan(
    page,
    response.fillPlans,
    scan.locatorMap,
    { dryRun: true },
  );
  const hintCounts: Record<string, number> = {};
  const typeCounts: Record<string, number> = {};
  for (const field of scan.formFields) {
    hintCounts[field.controlHint] = (hintCounts[field.controlHint] ?? 0) + 1;
  }
  for (const plan of response.fillPlans) {
    typeCounts[plan.fieldType] = (typeCounts[plan.fieldType] ?? 0) + 1;
  }

  const report = {
    timestamp: new Date().toISOString(),
    page: "https://recruit.inovance.com/?[REDACTED]",
    fieldCount: scan.formFields.length,
    authDetectorAuthenticated: auth.authenticated,
    locatorCount: Object.keys(scan.locatorMap).length,
    controlHints: hintCounts,
    planCount: response.fillPlans.length,
    fieldTypes: typeCounts,
    nameMatchesProfile,
    dryRunCount: results.filter((result) => result.action === "fill").length,
    skipCount: results.filter((result) => result.action === "skip").length,
    executedCount: results.filter((result) => result.executed).length,
    duration: Date.now() - startedAt,
  };
  mkdirSync(config.debug.outputDir, { recursive: true });
  const reportPath = join(config.debug.outputDir, "inovance-dryrun-report.json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf-8");
  console.log(JSON.stringify(report, null, 2));
  console.log(`report=${reportPath}`);
  if (!nameMatchesProfile) throw new Error("Name plan does not match Profile API.");
  if (report.executedCount !== 0) throw new Error("DryRun safety invariant failed.");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeBrowser();
  });
