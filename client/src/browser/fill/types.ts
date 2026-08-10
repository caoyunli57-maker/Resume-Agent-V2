/**
 * FillExecutor 类型定义 — Phase 2
 *
 * 不引入新字段 — 复用现有 LocatorInfo / FillPlanEntry
 */

import type { LocatorInfo } from "../page-parser.js";
import type { FillPlanEntry } from "../../api/server-client.js";
import { canExecute, MIN_EXECUTION_CONFIDENCE } from "./fill-policy.js";

/** 定位策略名称 */
export type LocatorStrategy =
  | "id"
  | "name"
  | "label"
  | "placeholder"
  | "css"
  | "xpath"
  | "combobox"
  | "file-upload"
  | "rich-text"
  | "date-segment"
  | "none";

/** locator-resolver 的结果 */
export interface ResolvedLocator {
  /** Playwright locator (仅 dryRun=false 时可用) */
  locator: unknown;              // Playwright Locator — 用 unknown 避免强依赖
  /** 使用的策略 */
  strategy: LocatorStrategy;
  /** 策略是否成功 */
  found: boolean;
}

/** 单字段填写结果 */
export interface FillResult {
  elementId: string;
  fieldLabel: string;
  fieldType: string;
  action: FillAction;
  strategy: LocatorStrategy;
  /** 值长度 (不打印完整值) */
  valueLength: number;
  /** 是否实际执行 (dryRun=false 时) */
  executed: boolean;
  /** 实际填写后的 DOM value 是否与期望值一致 */
  verified: boolean;
  /** 跳过原因 (如有) */
  skipReason?: string;
}

/** 填写动作类型 */
export type FillAction = "fill" | "type" | "skip";

/** FillExecutor 选项 */
export interface FillOptions {
  /** dryRun=true 时只打印，不操作 DOM */
  dryRun: boolean;
}

/** 默认选项 */
export const DEFAULT_FILL_OPTIONS: FillOptions = {
  dryRun: true,
};

// ── 安全门控 ──────────────────────────────

/** confidence < 此值时跳过 */
export const MIN_CONFIDENCE = MIN_EXECUTION_CONFIDENCE;

/** 暂不支持的 controlHint */
export const UNSUPPORTED_HINTS = new Set([
  "checkbox",
  "checkbox_group",
  "year_picker",
]);

/** 暂不支持的 fieldType 前缀 (unknown / 等) */
export const SKIP_FIELD_TYPES = new Set([
  "unknown",
  "",
]);

/**
 * 判断是否应跳过此条填写计划
 * 返回 null = 不跳过; 返回 string = 跳过原因
 */
export function checkSkip(entry: FillPlanEntry): string | null {
  const decision = canExecute(entry);
  return decision.allowed ? null : decision.reason;
}
