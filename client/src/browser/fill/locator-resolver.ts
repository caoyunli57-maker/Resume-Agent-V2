/**
 * Locator 解析器 — Phase 2
 *
 * 输入: elementId + locatorMap → 输出: Playwright Locator + 策略名
 *
 * 定位优先级:
 *   1. id      — getByLabel 后的 CSS #id
 *   2. name    — getByLabel 后的 CSS [name="..."]
 *   3. label   — page.getByLabel(text)
 *   4. placeholder — page.getByPlaceholder(text)
 *   5. css     — page.locator(css)
 *   6. xpath   — page.locator(xpath)
 */

import type { Page } from "playwright";
import type { LocatorInfo } from "../page-parser.js";
import type { LocatorStrategy, ResolvedLocator } from "./types.js";

/** 策略枚举 (按优先级) */
export const STRATEGY_ORDER: LocatorStrategy[] = [
  "id",
  "name",
  "label",
  "placeholder",
  "css",
  "xpath",
];

function escapeCssAttributeValue(value: string): string {
  return value
    .replace(/\\/gu, "\\\\")
    .replace(/"/gu, '\\"')
    .replace(/[\r\n\f]/gu, "\\A ");
}

/**
 * 在页面上尝试每种定位策略，返回第一个找到的
 *
 * @param page   Playwright Page (测试时可传 undefined — 仅 dryRun 模式)
 * @param info   locatorMap 中查出的 LocatorInfo
 * @returns ResolvedLocator (locator 在 dryRun 时可为 null)
 */
export async function resolveLocator(
  page: Page | null,
  info: LocatorInfo,
): Promise<ResolvedLocator> {
  for (const strategy of STRATEGY_ORDER) {
    const locator = tryBuildLocator(page, info, strategy);
    if (!locator) continue;

    // 验证 locator 是否真正存在（count > 0）
    try {
      const count = await locator.count();
      // A broad selector such as `input` is unsafe: Playwright would either
      // throw strict-mode errors or write to the wrong field. Continue to the
      // scanner's exact XPath when a strategy is ambiguous.
      if (count === 1) {
        return { locator, strategy, found: true };
      }
      if (
        strategy === "placeholder" &&
        info.placeholderIndex !== undefined &&
        info.placeholderIndex >= 0 &&
        info.placeholderIndex < count
      ) {
        return {
          locator: locator.nth(info.placeholderIndex),
          strategy,
          found: true,
        };
      }
      const ordinal = strategy === "name"
        ? info.nameIndex
        : strategy === "label"
          ? info.labelIndex
          : undefined;
      if (ordinal !== undefined && ordinal >= 0 && ordinal < count) {
        return { locator: locator.nth(ordinal), strategy, found: true };
      }
    } catch {
      // 继续下一个策略
    }
  }

  return { locator: null, strategy: "none", found: false };
}

/**
 * 根据策略构建 Playwright Locator (不验证存在性)
 */
function tryBuildLocator(
  page: Page | null,
  info: LocatorInfo,
  strategy: LocatorStrategy,
) {
  if (!page) return null;

  switch (strategy) {
    case "id":
      return info.id
        ? page.locator(`[id="${escapeCssAttributeValue(info.id)}"]`)
        : null;
    case "name":
      return info.name
        ? page.locator(`[name="${escapeCssAttributeValue(info.name)}"]`)
        : null;
    case "label":
      return info.label ? page.getByLabel(info.label, { exact: false }) : null;
    case "placeholder":
      return info.placeholder
        ? page.getByPlaceholder(info.placeholder)
        : null;
    case "css":
      return info.css ? page.locator(info.css) : null;
    case "xpath":
      // Scanner XPath values may start with `/html`, which Playwright does not
      // reliably infer as XPath. The explicit engine prefix keeps exact paths
      // usable after broad CSS candidates (for example `input`) are rejected.
      return info.xpath ? page.locator(`xpath=${info.xpath}`) : null;
    default:
      return null;
  }
}
