import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ApplicationRecord, FillSummary } from "./types.js";

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return fallback;
  }
}

export function readFillSummary(debugDirs: string[]): FillSummary {
  const fallback: FillSummary = {
    fieldCount: 0,
    planCount: 0,
    successCount: 0,
    skipCount: 0,
    verifySuccessCount: 0,
    duration: 0,
  };
  for (const directory of debugDirs) {
    const path = join(directory, "final-demo-report.json");
    if (existsSync(path)) return readJson(path, fallback);
  }
  return fallback;
}

export function readApplicationRecords(debugDirs: string[]): ApplicationRecord[] {
  for (const directory of debugDirs) {
    const path = join(directory, "application-report.json");
    if (existsSync(path)) {
      return readJson<{ applications: ApplicationRecord[] }>(path, { applications: [] }).applications;
    }
  }
  return [];
}
