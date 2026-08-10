import { strictEqual, ok } from "node:assert";
import type { PageScanResult } from "../browser/page-parser.js";
import type { FillPlanEntry } from "../api/server-client.js";
import type { FillResult } from "../browser/fill/types.js";
import { buildFinalDemoReport } from "./final-demo-report.js";

const scanResult = {
  page: {
    url: "https://example.com/resumeOperation.html?resumeId=secret#token",
    title: "简历",
  },
  formFields: [{}, {}, {}],
} as unknown as PageScanResult;

const plans = [{}, {}] as FillPlanEntry[];
const results = [
  { action: "fill", executed: true, verified: true },
  { action: "fill", executed: true, verified: false },
  { action: "skip", executed: false, verified: false },
] as FillResult[];

const report = buildFinalDemoReport(scanResult, plans, results, 1234);

strictEqual(report.fieldCount, 3);
strictEqual(report.planCount, 2);
strictEqual(report.successCount, 1);
strictEqual(report.verifySuccessCount, 1);
strictEqual(report.skipCount, 1);
strictEqual(report.duration, 1234);
strictEqual(report.page, "https://example.com/resumeOperation.html?[REDACTED]");
ok(!JSON.stringify(report).includes("secret"));
ok(!JSON.stringify(report).includes("token"));

console.log("final-demo-report: 9 passed, 0 failed");
