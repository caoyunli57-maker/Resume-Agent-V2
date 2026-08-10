/**
 * FillExecutor — Phase 2
 *
 * 安全浏览器表单填写引擎。
 *
 * 能力:
 * - 支持 text input、textarea、安全下拉选择和日期/月选择器
 * - 默认 dryRun=true (只打印，不写 DOM)
 * - confidence < 0.9 / 空 value / unknown fieldType → 跳过
 * - radio / checkbox → 暂时跳过
 *
 * 不修改:
 * - page-parser.ts / extract-form-elements.js / server-client.ts
 */

import type { Page } from "playwright";
import type { LocatorInfo, PageScanResult } from "../page-parser.js";
import type { FillPlanEntry } from "../../api/server-client.js";
import { resolveLocator } from "./locator-resolver.js";
import {
  verifyComboboxValue,
  verifyDateValue,
  verifyDropdownValue,
  verifyFill,
  verifyFileUpload,
  verifyRichTextValue,
} from "./fill-verifier.js";
import { dropdownHandler } from "./dropdown-handler.js";
import { comboboxHandler } from "./combobox-handler.js";
import { fileUploadHandler } from "./file-upload-handler.js";
import {
  configuredPathForFieldType,
  isFileFieldType,
} from "../../config/file-config.js";
import { dateHandler } from "./date-handler.js";
import { richTextHandler, resolveRichTextLocator } from "./rich-text-handler.js";
import {
  dateSegmentHandler,
  detectDateSegmentPart,
} from "./date-segment-handler.js";
import { decideChoiceForObservedOptions } from "../../agent-loop/choice-decision-client.js";
import {
  type FillResult,
  type FillOptions,
  DEFAULT_FILL_OPTIONS,
  type LocatorStrategy,
} from "./types.js";
import { canExecute } from "./fill-policy.js";
import { radioHandler } from "./radio-handler.js";

const DROPDOWN_HINTS = new Set(["dropdown", "select", "combobox"]);
const DATE_HINTS = new Set(["date_picker", "month_picker"]);

/**
 * 从 LocatorInfo 推断最佳定位策略 — 不经 Playwright 验证
 */
function inferBestStrategy(info: LocatorInfo): LocatorStrategy {
  if (info.id) return "id";
  if (info.name) return "name";
  if (info.label) return "label";
  if (info.placeholder) return "placeholder";
  if (info.css) return "css";
  if (info.xpath) return "xpath";
  return "none";
}

// ═══════════════════════════════════════════
//  主入口
// ═══════════════════════════════════════════

/**
 * 执行填表计划
 *
 * @param page        Playwright Page (dryRun 时可传 null)
 * @param entries     服务端返回的 FillPlanEntry[]
 * @param locatorMap  客户端维护的 elementId → LocatorInfo 映射
 * @param options     { dryRun: boolean }
 */
export async function executeFillPlan(
  page: Page | null,
  entries: FillPlanEntry[],
  locatorMap: Record<string, LocatorInfo>,
  options: FillOptions = DEFAULT_FILL_OPTIONS,
): Promise<FillResult[]> {
  const results: FillResult[] = [];

  for (const entry of entries) {
    const result = await fillOne(page, entry, locatorMap, options);
    results.push(result);
  }

  // 统计
  const attempted = results.filter((r) => r.executed).length;
  const verified = results.filter((r) => r.executed && r.verified).length;
  const skipped = results.filter((r) => r.action === "skip").length;
  console.log(
    `[fill-executor] ${verified} verified, ${attempted} attempted, ` +
    `${skipped} skipped, ${results.length} total`,
  );

  return results;
}

// ═══════════════════════════════════════════
//  单字段填写
// ═══════════════════════════════════════════

async function fillOne(
  page: Page | null,
  originalEntry: FillPlanEntry,
  locatorMap: Record<string, LocatorInfo>,
  options: FillOptions,
): Promise<FillResult> {
  const configuredFile = isFileFieldType(originalEntry.fieldType)
    ? configuredPathForFieldType(originalEntry.fieldType)
    : null;
  if (isFileFieldType(originalEntry.fieldType) && !configuredFile) {
    return {
      elementId: originalEntry.elementId,
      fieldLabel: originalEntry.fieldLabel,
      fieldType: originalEntry.fieldType,
      action: "skip",
      strategy: "file-upload",
      valueLength: 0,
      executed: false,
      verified: false,
      skipReason: "file_not_configured",
    };
  }
  let entry: FillPlanEntry = configuredFile
    ? { ...originalEntry, suggestedValue: configuredFile }
    : originalEntry;
  // Keep the semantic/profile value as the verification target. Dynamic
  // comboboxes can have intermediate levels (country → phone type), so an
  // earlier observed decision is not necessarily the final field value.
  // ── 1. 安全门控 ──────────────────────
  const policy = canExecute(entry);
  if (!policy.allowed) {
    console.log(`[fill-executor] SKIP ${entry.elementId}: ${policy.reason}`);
    return {
      elementId: entry.elementId,
      fieldLabel: entry.fieldLabel,
      fieldType: entry.fieldType,
      action: "skip",
      strategy: "none",
      valueLength: entry.suggestedValue.length,
      executed: false,
      verified: false,
      skipReason: policy.reason,
    };
  }

  // ── 2. 查找 LocatorInfo ─────────────
  const locInfo = locatorMap[entry.elementId];
  if (!locInfo) {
    return {
      elementId: entry.elementId,
      fieldLabel: entry.fieldLabel,
      fieldType: entry.fieldType,
      action: "skip",
      strategy: "none",
      valueLength: entry.suggestedValue.length,
      executed: false,
      verified: false,
      skipReason: `elementId "${entry.elementId}" 不在 locatorMap 中`,
    };
  }

  // ── 3. 推断最佳策略 (不解锁真实 locator) ──
  const bestStrategy = inferBestStrategy(locInfo);

  // ── 4. dryRun 模式 ──────────────────
  if (options.dryRun || !page) {
    console.log(
      `[fill-executor] DRYRUN ${entry.elementId}: ` +
      `"${entry.fieldLabel}" → ${entry.fieldType} ` +
      `[${bestStrategy}] ` +
      `value.length=${entry.suggestedValue.length}`,
    );
    return {
      elementId: entry.elementId,
      fieldLabel: entry.fieldLabel,
      fieldType: entry.fieldType,
      action: "fill",
      strategy: bestStrategy,
      valueLength: entry.suggestedValue.length,
      executed: false,
      verified: false,
      skipReason: "dryRun mode",
    };
  }

  // ── 5. 解析真实 locator ────────────
  // React Aria date segments are contenteditable spans. The rich-text resolver
  // climbs into a surrounding editable container, which hides the span role and
  // makes the later `role=spinbutton` check fail. Detect their date label before
  // resolving so the scanner's exact id/css locator is preserved.
  const hintedDatePart = entry.controlHint === "rich_text"
    ? detectDateSegmentPart(locInfo.ariaLabel ?? locInfo.label)
    : null;
  const richTextLocator = entry.controlHint === "rich_text" && !hintedDatePart
    ? await resolveRichTextLocator(page, locInfo)
    : null;
  const resolved = richTextLocator
    ? { locator: richTextLocator, strategy: "rich-text" as const, found: true }
    : await resolveLocator(page, locInfo);
  if (!resolved.found) {
    return {
      elementId: entry.elementId,
      fieldLabel: entry.fieldLabel,
      fieldType: entry.fieldType,
      action: "skip",
      strategy: "none",
      valueLength: entry.suggestedValue.length,
      executed: false,
      verified: false,
      skipReason: `无法定位: 所有策略均失败`,
    };
  }

  // ── 6. 真实填写 ─────────────────────
  try {
    const locator = resolved.locator as ReturnType<Page["locator"]>;
    if (entry.controlHint === "radio" || entry.controlHint === "radio_group") {
      const radioResult = await radioHandler.fill(locator);
      console.log(`[fill-executor] RADIO ${entry.elementId}: verified=${radioResult.success}${radioResult.reason ? ` reason=${radioResult.reason}` : ""}`);
      return {
        elementId: entry.elementId,
        fieldLabel: entry.fieldLabel,
        fieldType: entry.fieldType,
        action: radioResult.success ? "fill" : "skip",
        strategy: resolved.strategy,
        valueLength: entry.suggestedValue.length,
        executed: radioResult.success,
        verified: radioResult.success,
        ...(!radioResult.success ? { skipReason: radioResult.reason } : {}),
      };
    }
    if (entry.controlHint === "rich_text") {
      // React Aria 日期控件把 年/月/日 渲染成 <span role="spinbutton">，
      // 被扫描器标成 rich_text。检测到 spinbutton 时改用日期段键入逻辑，
      // 而不是当富文本打字。
      const isSpinbutton = hintedDatePart !== null &&
        (await locator.getAttribute("role").catch(() => "")) === "spinbutton";
      const datePart = isSpinbutton ? hintedDatePart : null;
      if (datePart) {
        const fillResult = await dateSegmentHandler.fill(
          page,
          locator,
          entry.suggestedValue,
          datePart,
        );
        if (!fillResult.success) {
          return {
            elementId: entry.elementId,
            fieldLabel: entry.fieldLabel,
            fieldType: entry.fieldType,
            action: "skip",
            strategy: "date-segment",
            valueLength: entry.suggestedValue.length,
            executed: false,
            verified: false,
            skipReason: `date_segment: ${fillResult.reason}`,
          };
        }
        const verification = await dateSegmentHandler.verify(
          locator,
          entry.suggestedValue,
          datePart,
        );
        console.log(
          `[fill-executor] DATE_SEGMENT ${entry.elementId}: ` +
          `[${datePart}] verified=${verification.success}`,
        );
        if (!verification.success) {
          console.warn(
            `[fill-executor] VERIFY ${entry.elementId}: ${verification.reason} ` +
            `(actual="${verification.actual}")`,
          );
        }
        return {
          elementId: entry.elementId,
          fieldLabel: entry.fieldLabel,
          fieldType: entry.fieldType,
          action: "fill",
          strategy: "date-segment",
          valueLength: entry.suggestedValue.length,
          executed: true,
          verified: verification.success,
        };
      }
      const fillResult = await richTextHandler.fill(page, locator, entry.suggestedValue);
      if (!fillResult.success) {
        return {
          elementId: entry.elementId,
          fieldLabel: entry.fieldLabel,
          fieldType: entry.fieldType,
          action: "skip",
          strategy: "rich-text",
          valueLength: entry.suggestedValue.length,
          executed: false,
          verified: false,
          skipReason: fillResult.reason,
        };
      }
      const verification = await verifyRichTextValue(page, locator, entry.suggestedValue);
      console.log(
        `[fill-executor] RICH_TEXT ${entry.elementId}: ` +
        `[${fillResult.strategy}] verified=${verification.verified}`,
      );
      if (!verification.verified) {
        console.warn(
          `[fill-executor] VERIFY ${entry.elementId}: ${verification.reason} ` +
          `(actual.length=${verification.actualLength})`,
        );
      }
      return {
        elementId: entry.elementId,
        fieldLabel: entry.fieldLabel,
        fieldType: entry.fieldType,
        action: "fill",
        strategy: "rich-text",
        valueLength: entry.suggestedValue.length,
        executed: true,
        verified: verification.verified,
      };
    }

    if (isFileFieldType(entry.fieldType)) {
      const upload = await fileUploadHandler.fill(
        page,
        locator,
        entry.suggestedValue,
        entry.fieldType,
      );
      if (!upload.success) {
        return {
          elementId: entry.elementId,
          fieldLabel: entry.fieldLabel,
          fieldType: entry.fieldType,
          action: "skip",
          strategy: "file-upload",
          valueLength: 0,
          executed: false,
          verified: false,
          skipReason: upload.reason,
        };
      }
      const verification = await verifyFileUpload(page, locator, entry.suggestedValue);
      console.log(
        `[fill-executor] FILE ${entry.elementId}: ` +
        `[${upload.strategy}] verified=${verification.success}`,
      );
      return {
        elementId: entry.elementId,
        fieldLabel: entry.fieldLabel,
        fieldType: entry.fieldType,
        action: "fill",
        strategy: "file-upload",
        valueLength: 0,
        executed: true,
        verified: verification.success,
        ...(!verification.success ? { skipReason: verification.reason } : {}),
      };
    }

    if (entry.controlHint === "combobox") {
      const comboboxResult = await comboboxHandler.fill(
        page,
        locator,
        entry.suggestedValue,
        undefined,
        async (optionTexts) => {
          const decision = await decideChoiceForObservedOptions(entry, optionTexts);
          if (decision) {
            console.log(`[decision] ${entry.elementId}: 选择当前层 “${decision.optionText}” (${decision.source})`);
          }
          return decision?.optionText ?? null;
        },
      );
      if (!comboboxResult.success) {
        const optionSummary = comboboxResult.availableOptions?.length
          ? ` (页面选项: ${comboboxResult.availableOptions.join(" / ")})`
          : "";
        return {
          elementId: entry.elementId,
          fieldLabel: entry.fieldLabel,
          fieldType: entry.fieldType,
          action: "skip",
          strategy: "combobox",
          valueLength: entry.suggestedValue.length,
          executed: false,
          verified: false,
          skipReason: `${comboboxResult.reason}${optionSummary}`,
        };
      }
      const verification = await verifyComboboxValue(
        page,
        locator,
        entry.suggestedValue,
      );
      console.log(
        `[fill-executor] COMBOBOX ${entry.elementId}: ` +
        `[${comboboxResult.framework ?? "aria"}] verified=${verification.success}`,
      );
      if (!verification.success) {
        console.warn(
          `[fill-executor] VERIFY ${entry.elementId}: ${verification.reason} ` +
          `(actual.length=${verification.actualLength})`,
        );
      }
      return {
        elementId: entry.elementId,
        fieldLabel: entry.fieldLabel,
        fieldType: entry.fieldType,
        action: "fill",
        strategy: "combobox",
        valueLength: entry.suggestedValue.length,
        executed: true,
        verified: verification.success,
      };
    }

    if (DATE_HINTS.has(entry.controlHint)) {
      const controlHint = entry.controlHint as "date_picker" | "month_picker";
      const dateResult = await dateHandler.fill(
        page,
        locator,
        entry.suggestedValue,
        controlHint,
      );
      if (!dateResult.success) {
        return {
          elementId: entry.elementId,
          fieldLabel: entry.fieldLabel,
          fieldType: entry.fieldType,
          action: "skip",
          strategy: resolved.strategy,
          valueLength: entry.suggestedValue.length,
          executed: false,
          verified: false,
          skipReason: `date: ${dateResult.reason}`,
        };
      }

      const verification = await verifyDateValue(
        page,
        locator,
        entry.suggestedValue,
        controlHint,
      );
      console.log(
        `[fill-executor] DATE ${entry.elementId}: ` +
        `[${dateResult.strategy}] verified=${verification.success}`,
      );
      if (!verification.success) {
        console.warn(
          `[fill-executor] VERIFY ${entry.elementId}: ${verification.reason} ` +
          `(actual.length=${verification.actualLength})`,
        );
      }
      return {
        elementId: entry.elementId,
        fieldLabel: entry.fieldLabel,
        fieldType: entry.fieldType,
        action: "fill",
        strategy: resolved.strategy,
        valueLength: entry.suggestedValue.length,
        executed: true,
        verified: verification.success,
      };
    }

    if (DROPDOWN_HINTS.has(entry.controlHint)) {
      const dropdownResult = await dropdownHandler.fill(
        page,
        locator,
        entry.suggestedValue,
      );
      if (!dropdownResult.success) {
        return {
          elementId: entry.elementId,
          fieldLabel: entry.fieldLabel,
          fieldType: entry.fieldType,
          action: "skip",
          strategy: resolved.strategy,
          valueLength: entry.suggestedValue.length,
          executed: false,
          verified: false,
          skipReason: `dropdown: ${dropdownResult.reason}`,
        };
      }

      const verification = await verifyDropdownValue(
        page,
        locator,
        entry.suggestedValue,
      );
      console.log(
        `[fill-executor] DROPDOWN ${entry.elementId}: ` +
        `[${dropdownResult.strategy}] verified=${verification.success}`,
      );
      if (!verification.success) {
        console.warn(
          `[fill-executor] VERIFY ${entry.elementId}: ${verification.reason} ` +
          `(actual.length=${verification.actualLength})`,
        );
      }
      return {
        elementId: entry.elementId,
        fieldLabel: entry.fieldLabel,
        fieldType: entry.fieldType,
        action: "fill",
        strategy: resolved.strategy,
        valueLength: entry.suggestedValue.length,
        executed: true,
        verified: verification.success,
      };
    }

    await locator.fill(entry.suggestedValue);
    let verification = await verifyFill(page, locator, entry.suggestedValue);
    if (!verification.success) {
      // Some controlled/masked inputs immediately discard `fill()`. Simulate the
      // user's keystrokes once before reporting failure.
      try {
        await locator.click();
        await locator.press("Control+A");
        await locator.pressSequentially(entry.suggestedValue, { delay: 15 });
        await locator.blur();
        verification = await verifyFill(page, locator, entry.suggestedValue);
      } catch {
        // Keep the first verification result; the report remains non-sensitive.
      }
    }
    console.log(
      `[fill-executor] FILL ${entry.elementId}: ` +
      `"${entry.fieldLabel}" → ${entry.fieldType} ` +
      `[${resolved.strategy}] verified=${verification.success}`,
    );
    if (!verification.success) {
      console.warn(
        `[fill-executor] VERIFY ${entry.elementId}: ${verification.reason} ` +
        `(actual.length=${verification.actual.length})`,
      );
    }
    return {
      elementId: entry.elementId,
      fieldLabel: entry.fieldLabel,
      fieldType: entry.fieldType,
      action: "fill",
      strategy: resolved.strategy,
      valueLength: entry.suggestedValue.length,
      executed: true,
      verified: verification.success,
    };
  } catch (err) {
    return {
      elementId: entry.elementId,
      fieldLabel: entry.fieldLabel,
      fieldType: entry.fieldType,
      action: "skip",
      strategy: resolved.strategy,
      valueLength: entry.suggestedValue.length,
      executed: false,
      verified: false,
      skipReason: `fill 失败: ${(err as Error).message}`,
    };
  }
}
