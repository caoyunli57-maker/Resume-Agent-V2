/**
 * DateSegmentHandler — React Aria DateField 的年/月/日 段填写
 *
 * 汇川等招聘站的日期控件是 React Aria 的 DateField：年/月/日 是三个
 * 独立 <span role="spinbutton">，各自携带自己的 aria-label（如
 * "年, 请选择开始时间"）。它们不是富文本，正确交互是：点击聚焦该段 →
 * 键入数字 → Tab 提交。
 *
 * 扫描器把这些段标成 rich_text，导致旧代码用富文本填充失败（只写入 1 个字符）。
 * 此 handler 在 fill-executor 中按 role=spinbutton 分流到这里的键入逻辑。
 */

import type { Locator, Page } from "playwright";

/**
 * Date segments can sit beneath fixed page chrome or a card-level hit area.
 * Do not inherit the browser-wide 30s action timeout for one small segment.
 */
const DATE_SEGMENT_INTERACTION_TIMEOUT_MS = 3_000;

export type DateSegmentPart = "year" | "month" | "day";

export interface DateSegmentFillResult {
  success: boolean;
  reason: string;
  part: DateSegmentPart | null;
}

export interface DateSegmentVerifyResult {
  success: boolean;
  actual: string;
  reason: string;
}

/** 从 aria-label/label 判断该段是 年/月/日 的哪一个。 */
export function detectDateSegmentPart(label: string | null | undefined): DateSegmentPart | null {
  const text = label ?? "";
  if (/年/u.test(text)) return "year";
  if (/月/u.test(text)) return "month";
  if (/日|号/u.test(text)) return "day";
  return null;
}

/** 解析 "2024.09" / "2024-09-01" / "2024年9月" 等日期值。 */
export function parseDateParts(value: string): { year: number; month: number; day: number | null } | null {
  const text = value.normalize("NFKC").trim();
  const match = text.match(
    /^(\d{4})(?:\s*(?:-|\/|\.|年)\s*)(\d{1,2})(?:(?:\s*(?:-|\/|\.|月)\s*)(\d{1,2})\s*日?)?\s*月?$/u,
  );
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = match[3] === undefined ? null : Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12) return null;
  if (day !== null && (day < 1 || day > 31)) return null;
  return { year, month, day };
}

function targetPartValue(parts: { year: number; month: number; day: number | null }, part: DateSegmentPart): string {
  if (part === "year") return String(parts.year);
  if (part === "month") return String(parts.month);
  // 知识库常只存 年月（如 2024.09），日段缺省取 1，保证日期完整可提交。
  return parts.day === null ? "1" : String(parts.day);
}

export function resolveDateSegmentFill(
  value: string,
  part: DateSegmentPart | null,
): { target: string; parts: { year: number; month: number; day: number | null } } | null {
  if (!part) return null;
  const parts = parseDateParts(value);
  if (!parts) return null;
  return { target: targetPartValue(parts, part), parts };
}

/**
 * 键入填充单个 React Aria 日期段：
 * 滚动到可见位置 → DOM 聚焦 → 全选 → 键入数字 → Tab 提交。
 *
 * Some recruitment pages place a transparent click target over the visual
 * DateField. `focus()` still reaches the contenteditable segment without
 * waiting for that pointer interceptor. A forced click remains a bounded
 * compatibility fallback for widgets that only initialise on pointer input.
 */
export async function fillDateSegment(
  page: Page,
  locator: Locator,
  value: string,
  part: DateSegmentPart | null,
): Promise<DateSegmentFillResult> {
  const resolved = resolveDateSegmentFill(value, part);
  if (!resolved) {
    return {
      success: false,
      reason: resolved === null && part === null
        ? "unknown_date_segment_part"
        : "unsupported_date_format",
      part,
    };
  }
  try {
    await locator.scrollIntoViewIfNeeded({
      timeout: DATE_SEGMENT_INTERACTION_TIMEOUT_MS,
    });
    try {
      await locator.focus({ timeout: DATE_SEGMENT_INTERACTION_TIMEOUT_MS });
    } catch (focusError) {
      try {
        await locator.click({
          force: true,
          timeout: DATE_SEGMENT_INTERACTION_TIMEOUT_MS,
        });
      } catch (clickError) {
        throw new Error(
          "date_segment_focus_failed: " +
          `focus=${(focusError as Error).message}; ` +
          `forced_click=${(clickError as Error).message}`,
        );
      }
    }
    await locator.press("Control+A").catch(() => {});
    await locator.pressSequentially(resolved.target);
    await page.waitForTimeout(80);
    await locator.press("Tab").catch(() => {});
    return { success: true, reason: "date_segment_filled", part };
  } catch (error) {
    return { success: false, reason: `fill_failed: ${(error as Error).message}`, part };
  }
}

/** 验证段值：读出段内文本，取数字与期望部分比较（容忍 "09" vs "9"）。 */
export async function verifyDateSegment(
  locator: Locator,
  value: string,
  part: DateSegmentPart | null,
): Promise<DateSegmentVerifyResult> {
  const resolved = resolveDateSegmentFill(value, part);
  if (!resolved) {
    return { success: false, actual: "", reason: "unsupported_date_format" };
  }
  try {
    const actual = (await locator.evaluate((element) =>
      (element.getAttribute("aria-valuetext") ?? element.textContent ?? "").trim(),
    )) ?? "";
    const actualDigits = actual.replace(/[^\d]/gu, "");
    const expected = Number(resolved.target);
    const match = actualDigits.length > 0 && Number(actualDigits) === expected;
    return {
      success: match,
      actual,
      reason: match ? "date segment matches expected value" : "date segment does not match expected value",
    };
  } catch (error) {
    return { success: false, actual: "", reason: `verification_failed: ${(error as Error).message}` };
  }
}

export const dateSegmentHandler = {
  fill: fillDateSegment,
  verify: verifyDateSegment,
};
