import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { FillPlanEntry } from "../api/server-client.js";
import type { FillResult } from "../browser/fill/types.js";
import { config } from "../config/config.js";

export type ApplicationStatus = "draft" | "filling" | "completed" | "submitted";

interface ApplicationCheckpoint {
  page: string;
  completedElementIds: string[];
  updatedTime: string;
}

interface CheckpointStore {
  applications: Record<string, ApplicationCheckpoint>;
}

export interface ApplicationAttemptReport {
  company: string;
  url: string;
  time: string;
  status: Exclude<ApplicationStatus, "submitted">;
  result: {
    planCount: number;
    executedCount: number;
    verifiedCount: number;
    failedCount: number;
    completedElementIds: string[];
    failedElementIds: string[];
    failures: Array<{ elementId: string; reason: string }>;
  };
}

interface ApplicationReportStore {
  applications: ApplicationAttemptReport[];
}

export interface ApplicationManagerOptions {
  debugDir?: string;
}

export class ApplicationManager {
  readonly checkpointPath: string;
  readonly reportPath: string;

  constructor(options: ApplicationManagerOptions = {}) {
    const debugDir = options.debugDir ?? config.debug.outputDir;
    mkdirSync(debugDir, { recursive: true });
    this.checkpointPath = join(debugDir, "application-checkpoint.json");
    this.reportPath = join(debugDir, "application-report.json");
  }

  getPendingEntries(entries: FillPlanEntry[], rawUrl: string): FillPlanEntry[] {
    const completed = new Set(this.getCompletedElementIds(rawUrl));
    return entries.filter((entry) => !completed.has(entry.elementId));
  }

  getCompletedElementIds(rawUrl: string): string[] {
    const key = applicationKey(rawUrl);
    return this.readCheckpoints().applications[key]?.completedElementIds ?? [];
  }

  recordCheckpoint(rawUrl: string, results: FillResult[]): string[] {
    const store = this.readCheckpoints();
    const key = applicationKey(rawUrl);
    const existing = new Set(store.applications[key]?.completedElementIds ?? []);
    for (const result of results) {
      if (result.executed && result.verified) existing.add(result.elementId);
    }
    const completedElementIds = [...existing].sort();
    store.applications[key] = {
      page: sanitizeApplicationUrl(rawUrl),
      completedElementIds,
      updatedTime: new Date().toISOString(),
    };
    this.writeJson(this.checkpointPath, store);
    return completedElementIds;
  }

  recordAttempt(
    company: string,
    rawUrl: string,
    plans: FillPlanEntry[],
    results: FillResult[],
  ): ApplicationAttemptReport {
    const completedElementIds = this.recordCheckpoint(rawUrl, results);
    const executableIds = new Set(plans.map((plan) => plan.elementId));
    const completedForPlan = completedElementIds.filter((id) => executableIds.has(id));
    const status: ApplicationAttemptReport["status"] =
      plans.length > 0 && completedForPlan.length >= executableIds.size
        ? "completed"
        : results.some((result) => result.executed)
          ? "filling"
          : "draft";
    const report: ApplicationAttemptReport = {
      company: company.trim() || "unknown",
      url: sanitizeApplicationUrl(rawUrl),
      time: new Date().toISOString(),
      status,
      result: {
        planCount: plans.length,
        executedCount: results.filter((result) => result.executed).length,
        verifiedCount: results.filter((result) => result.executed && result.verified).length,
        failedCount: results.filter((result) => !result.verified).length,
        completedElementIds: completedForPlan,
        failedElementIds: results
          .filter((result) => !result.verified)
          .map((result) => result.elementId),
        failures: results
          .filter((result) => !result.verified)
          .map((result) => ({
            elementId: result.elementId,
            reason: result.skipReason ?? "verification_failed",
          })),
      },
    };
    const store = this.readReports();
    store.applications.push(report);
    this.writeJson(this.reportPath, store);
    return report;
  }

  private readCheckpoints(): CheckpointStore {
    return this.readJson<CheckpointStore>(this.checkpointPath, { applications: {} });
  }

  private readReports(): ApplicationReportStore {
    return this.readJson<ApplicationReportStore>(this.reportPath, { applications: [] });
  }

  private readJson<T>(path: string, fallback: T): T {
    if (!existsSync(path)) return fallback;
    try {
      return JSON.parse(readFileSync(path, "utf-8")) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(path: string, value: unknown): void {
    writeFileSync(path, JSON.stringify(value, null, 2), "utf-8");
  }
}

export function sanitizeApplicationUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "[REDACTED]";
  }
}

export function applicationKey(rawUrl: string): string {
  return createHash("sha256").update(rawUrl).digest("hex");
}

export function inferCompany(pageTitle: string, rawUrl: string): string {
  const title = pageTitle.trim();
  if (title) return title.substring(0, 100);
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return "unknown";
  }
}
