import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PageScanResult } from "../browser/page-parser.js";
import type { FillPlanEntry } from "../api/server-client.js";
import type { FillResult } from "../browser/fill/types.js";
import { config } from "../config/config.js";

export interface FinalDemoReport {
  timestamp: string;
  page: string;
  fieldCount: number;
  planCount: number;
  successCount: number;
  skipCount: number;
  verifySuccessCount: number;
  duration: number;
}

function sanitizePageUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const hasSensitiveSuffix = Boolean(url.search || url.hash);
    return `${url.origin}${url.pathname}${hasSensitiveSuffix ? "?[REDACTED]" : ""}`;
  } catch {
    return "[REDACTED]";
  }
}

export function buildFinalDemoReport(
  scanResult: PageScanResult,
  plans: FillPlanEntry[],
  results: FillResult[],
  duration: number,
): FinalDemoReport {
  const verifiedResults = results.filter((result) => result.executed && result.verified);

  return {
    timestamp: new Date().toISOString(),
    page: sanitizePageUrl(scanResult.page.url),
    fieldCount: scanResult.formFields.length,
    planCount: plans.length,
    successCount: verifiedResults.length,
    skipCount: results.filter((result) => result.action === "skip").length,
    verifySuccessCount: verifiedResults.length,
    duration,
  };
}

export function saveFinalDemoReport(report: FinalDemoReport): string {
  mkdirSync(config.debug.outputDir, { recursive: true });
  const reportPath = join(config.debug.outputDir, "final-demo-report.json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf-8");
  return reportPath;
}
