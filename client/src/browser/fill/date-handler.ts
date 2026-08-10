import type { Locator, Page } from "playwright";
import {
  normalizeDate,
  type DateControlHint,
} from "./date-normalizer.js";

export type DateStrategy =
  | "native-date"
  | "native-month"
  | "element-plus"
  | "ant-design"
  | "none";

export interface DateFillResult {
  success: boolean;
  reason: string;
  strategy: DateStrategy;
  normalizedLength: number;
}

const POPUP_TIMEOUT_MS = 3_000;

async function classRoot(locator: Locator, className: string): Promise<Locator | null> {
  const ownClass = (await locator.getAttribute("class")) ?? "";
  if (ownClass.split(/\s+/u).includes(className)) return locator;
  const descendant = locator.locator(`.${className}`);
  if ((await descendant.count()) > 0) return descendant.first();
  const ancestor = locator.locator(
    `xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' ${className} ')][1]`,
  );
  return (await ancestor.count()) > 0 ? ancestor.first() : null;
}

async function clickExactCell(cells: Locator, expectedTexts: string[]): Promise<boolean> {
  const texts = (await cells.allTextContents()).map((text) =>
    text.normalize("NFKC").replace(/\s+/gu, "").trim()
  );
  const index = texts.findIndex((text) => expectedTexts.includes(text));
  if (index < 0) return false;
  await cells.nth(index).click();
  return true;
}

async function navigateElementPlus(
  popup: Locator,
  year: number,
  month: number,
): Promise<boolean> {
  for (let attempt = 0; attempt < 240; attempt++) {
    const headerText = (await popup.locator(".el-date-picker__header").first().textContent()) ?? "";
    const parts = headerText.normalize("NFKC").match(/(\d{4})\D+(\d{1,2})/u);
    if (!parts) return false;
    const currentYear = Number(parts[1]);
    const currentMonth = Number(parts[2]);
    if (currentYear === year && currentMonth === month) return true;

    if (currentYear !== year) {
      const selector = currentYear > year ? ".d-arrow-left" : ".d-arrow-right";
      await popup.locator(selector).first().click();
    } else {
      const selector = currentMonth > month ? ".arrow-left" : ".arrow-right";
      await popup.locator(selector).first().click();
    }
  }
  return false;
}

async function fillElementPlus(
  page: Page,
  root: Locator,
  normalized: string,
  controlHint: DateControlHint,
): Promise<DateFillResult> {
  const input = root.locator("input").first();
  await ((await input.count()) > 0 ? input : root).click();
  const popup = page.locator(".el-picker-panel:visible, .el-date-picker:visible").last();
  await popup.waitFor({ state: "visible", timeout: POPUP_TIMEOUT_MS });

  const [yearText, monthText, dayText] = normalized.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  if (controlHint === "month_picker") {
    const header = (await popup.textContent()) ?? "";
    const currentYear = Number(header.normalize("NFKC").match(/\d{4}/u)?.[0] ?? NaN);
    if (!Number.isFinite(currentYear)) {
      return { success: false, reason: "calendar_navigation_failed", strategy: "element-plus", normalizedLength: normalized.length };
    }
    for (let current = currentYear; current !== year;) {
      const selector = current > year ? ".d-arrow-left" : ".d-arrow-right";
      await popup.locator(selector).first().click();
      current += current > year ? -1 : 1;
    }
    const selected = await clickExactCell(
      popup.locator(".el-month-table td:not(.disabled)"),
      [`${month}月`, String(month)],
    );
    return { success: selected, reason: selected ? "date_selected" : "date_not_found", strategy: "element-plus", normalizedLength: normalized.length };
  }

  if (!(await navigateElementPlus(popup, year, month))) {
    return { success: false, reason: "calendar_navigation_failed", strategy: "element-plus", normalizedLength: normalized.length };
  }
  const selected = await clickExactCell(
    popup.locator(".el-date-table td.current:not(.disabled)"),
    [String(Number(dayText))],
  );
  return { success: selected, reason: selected ? "date_selected" : "date_not_found", strategy: "element-plus", normalizedLength: normalized.length };
}

async function navigateAntYear(popup: Locator, targetYear: number): Promise<boolean> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const header = (await popup.locator(".ant-picker-header-view").first().textContent()) ?? "";
    const currentYear = Number(header.normalize("NFKC").match(/\d{4}/u)?.[0] ?? NaN);
    if (!Number.isFinite(currentYear)) return false;
    if (currentYear === targetYear) return true;
    const selector = currentYear > targetYear
      ? ".ant-picker-header-super-prev-btn"
      : ".ant-picker-header-super-next-btn";
    await popup.locator(selector).first().click();
  }
  return false;
}

async function fillAntDesign(
  page: Page,
  root: Locator,
  normalized: string,
  controlHint: DateControlHint,
): Promise<DateFillResult> {
  const input = root.locator("input").first();
  await ((await input.count()) > 0 ? input : root).click();
  const popup = page.locator(".ant-picker-dropdown:visible").last();
  await popup.waitFor({ state: "visible", timeout: POPUP_TIMEOUT_MS });

  const [yearText, monthText] = normalized.split("-");
  if (!(await navigateAntYear(popup, Number(yearText)))) {
    return { success: false, reason: "calendar_navigation_failed", strategy: "ant-design", normalizedLength: normalized.length };
  }

  const title = controlHint === "month_picker" ? normalized : normalized;
  const cell = popup.locator(`td[title="${title}"]:not(.ant-picker-cell-disabled)`);
  if ((await cell.count()) === 0) {
    const monthButton = popup.locator(".ant-picker-month-btn");
    if (controlHint === "date_picker" && (await monthButton.count()) > 0) {
      const currentMonth = Number(
        ((await monthButton.first().textContent()) ?? "").normalize("NFKC").match(/\d{1,2}/u)?.[0] ?? NaN,
      );
      const targetMonth = Number(monthText);
      if (Number.isFinite(currentMonth)) {
        for (let month = currentMonth; month !== targetMonth;) {
          const selector = month > targetMonth
            ? ".ant-picker-header-prev-btn"
            : ".ant-picker-header-next-btn";
          await popup.locator(selector).first().click();
          month += month > targetMonth ? -1 : 1;
        }
      }
    }
  }

  const refreshedCell = popup.locator(`td[title="${title}"]:not(.ant-picker-cell-disabled)`);
  if ((await refreshedCell.count()) === 0) {
    return { success: false, reason: "date_not_found", strategy: "ant-design", normalizedLength: normalized.length };
  }
  await refreshedCell.first().click();
  const confirm = popup.locator(".ant-picker-ok button:visible");
  if ((await confirm.count()) > 0) await confirm.first().click();
  return { success: true, reason: "date_selected", strategy: "ant-design", normalizedLength: normalized.length };
}

async function fill(
  page: Page,
  locator: Locator,
  expectedValue: string,
  controlHint: DateControlHint,
): Promise<DateFillResult> {
  const normalized = normalizeDate(expectedValue, controlHint);
  if (!normalized.success) {
    return { success: false, reason: normalized.reason, strategy: "none", normalizedLength: 0 };
  }

  try {
    const inputType = await locator.evaluate((element) =>
      element instanceof HTMLInputElement ? element.type.toLowerCase() : ""
    );
    if (inputType === "date" || inputType === "month") {
      await locator.fill(normalized.value);
      return {
        success: true,
        reason: "date_filled",
        strategy: inputType === "date" ? "native-date" : "native-month",
        normalizedLength: normalized.value.length,
      };
    }

    const elementRoot = await classRoot(locator, "el-date-editor") ??
      await classRoot(locator, "el-date-picker");
    if (elementRoot) {
      return await fillElementPlus(page, elementRoot, normalized.value, controlHint);
    }

    const antRoot = await classRoot(locator, "ant-picker");
    if (antRoot) {
      return await fillAntDesign(page, antRoot, normalized.value, controlHint);
    }

    return { success: false, reason: "unsupported_date_picker", strategy: "none", normalizedLength: normalized.value.length };
  } catch {
    return { success: false, reason: "interaction_failed", strategy: "none", normalizedLength: normalized.value.length };
  }
}

export const dateHandler = { fill };
