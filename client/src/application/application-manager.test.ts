import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strictEqual, deepStrictEqual, ok } from "node:assert";
import type { FillPlanEntry } from "../api/server-client.js";
import type { FillResult } from "../browser/fill/types.js";
import {
  ApplicationManager,
  applicationKey,
  inferCompany,
  sanitizeApplicationUrl,
} from "./application-manager.js";

const debugDir = mkdtempSync(join(tmpdir(), "resume-agent-application-"));
const manager = new ApplicationManager({ debugDir });
const url = "https://jobs.example.com/apply?id=secret#token";
const plans = ["field-1", "field-2"].map((elementId) => ({
  elementId,
  fieldLabel: elementId,
  fieldType: "basic.name",
  suggestedValue: "private-value",
  controlHint: "text",
  confidence: 1,
})) as FillPlanEntry[];
const verifiedResult = {
  elementId: "field-1",
  action: "fill",
  executed: true,
  verified: true,
} as FillResult;
const failedResult = {
  elementId: "field-2",
  action: "skip",
  executed: false,
  verified: false,
} as FillResult;

strictEqual(sanitizeApplicationUrl(url), "https://jobs.example.com/apply");
ok(applicationKey(url) !== applicationKey("https://jobs.example.com/apply?id=another"));
strictEqual(inferCompany("Example 招聘", url), "Example 招聘");
deepStrictEqual(manager.getPendingEntries(plans, url).map((entry) => entry.elementId), ["field-1", "field-2"]);

manager.recordCheckpoint(url, [verifiedResult]);
deepStrictEqual(manager.getCompletedElementIds(url), ["field-1"]);
deepStrictEqual(manager.getPendingEntries(plans, url).map((entry) => entry.elementId), ["field-2"]);

const first = manager.recordAttempt("Example", url, plans, [verifiedResult, failedResult]);
strictEqual(first.status, "filling");
strictEqual(first.result.verifiedCount, 1);
deepStrictEqual(first.result.failedElementIds, ["field-2"]);

const secondResult = { ...verifiedResult, elementId: "field-2" } as FillResult;
const second = manager.recordAttempt("Example", url, plans, [secondResult]);
strictEqual(second.status, "completed");
deepStrictEqual(second.result.completedElementIds, ["field-1", "field-2"]);

const serialized = readFileSync(manager.reportPath, "utf-8");
ok(!serialized.includes("private-value"));
ok(!serialized.includes("secret"));
ok(!serialized.includes("token"));

console.log("application-manager: 11 passed, 0 failed");
