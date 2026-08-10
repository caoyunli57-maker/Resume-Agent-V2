import type { Locator, Page } from "playwright";

export type DropdownStrategy =
  | "element-plus"
  | "ant-design"
  | "aria"
  | "native-select"
  | "none";

export interface DropdownFillResult {
  success: boolean;
  reason: string;
  strategy: DropdownStrategy;
}

const POPUP_TIMEOUT_MS = 3_000;

export function normalizeText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/gu, "").trim();
}

/**
 * 学历等常见枚举词的同义组。页面选项（如"硕士"）与知识库值
 * （如"硕士研究生"）经常只是同一学位等级的不同叫法，用同义组兜底匹配。
 */
const DEGREE_ALIAS_GROUPS: string[][] = [
  ["硕士研究生", "硕士", "研究生", "硕士学位"],
  ["博士研究生", "博士", "博士学位"],
  ["大学本科", "本科", "学士", "本科学历"],
  ["大专", "专科", "大学专科"],
];

function shareDegreeAlias(option: string, expected: string): boolean {
  if (DEGREE_ALIAS_GROUPS.some((group) =>
    group.includes(option) && group.includes(expected),
  )) return true;
  // Some profile exports add words such as “学历” or omit “硕士”. Reduce both
  // spellings to a degree family before matching the site's shorter option.
  const degreeFamily = (value: string): string | null => {
    if (/博士/u.test(value)) return "doctor";
    if (/硕士|研究生/u.test(value)) return "master";
    if (/本科|学士/u.test(value)) return "bachelor";
    if (/大专|专科/u.test(value)) return "associate";
    return null;
  };
  const optionFamily = degreeFamily(option);
  return optionFamily !== null && optionFamily === degreeFamily(expected);
}

export function optionTextMatches(optionText: string, expectedValue: string): boolean {
  const expected = normalizeText(expectedValue);
  if (!expected) return false;
  return findMatchingOptionIndex([optionText], expectedValue) === 0;
}

/**
 * 在页面选项里找期望值，支持双向子串与学位别名：
 *   4 = 完全一致
 *   3 = 选项包含期望值（选项更宽泛，如 "硕士研究生" 含 "硕士"）
 *   2 = 期望值包含选项（期望值更宽泛，如 "硕士研究生" 被 "硕士" 包含）
 *   2 = 属于同一学位同义组
 * 分数相同时取靠前的选项，避免歧义时误选。
 */
export function findMatchingOptionIndex(
  optionTexts: string[],
  expectedValue: string,
): number {
  const expected = normalizeText(expectedValue);
  if (!expected) return -1;

  const normalized = optionTexts.map(normalizeText);
  let bestIndex = -1;
  let bestScore = 0;
  for (let i = 0; i < normalized.length; i++) {
    const option = normalized[i];
    if (!option) continue;
    let score = 0;
    if (option === expected) score = 4;
    else if (option.includes(expected)) score = 3;
    else if (option.length >= 2 && expected.includes(option)) score = 2;
    else if (shareDegreeAlias(option, expected)) score = 2;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  return bestIndex;
}

async function findClassRoot(
  locator: Locator,
  className: string,
): Promise<Locator | null> {
  const root = locator.locator(
    `xpath=ancestor-or-self::*[contains(concat(' ', normalize-space(@class), ' '), ' ${className} ')][1]`,
  );
  return (await root.count()) > 0 ? root.first() : null;
}

async function findRoleCombobox(locator: Locator): Promise<Locator | null> {
  if ((await locator.getAttribute("role"))?.toLowerCase() === "combobox") {
    return locator;
  }

  const descendant = locator.locator('[role="combobox"]');
  if ((await descendant.count()) > 0) return descendant.first();

  const root = locator.locator("xpath=ancestor-or-self::*[@role='combobox'][1]");
  if ((await root.count()) > 0) return root.first();

  if ((await locator.getAttribute("aria-haspopup"))?.toLowerCase() === "listbox") {
    return locator;
  }
  return null;
}

async function clickMatchingOption(
  options: Locator,
  expectedValue: string,
  strategy: DropdownStrategy,
): Promise<DropdownFillResult> {
  const optionTexts = await options.allTextContents();
  const index = findMatchingOptionIndex(optionTexts, expectedValue);
  if (index < 0) {
    return { success: false, reason: "option_not_found", strategy };
  }

  await options.nth(index).click();
  return { success: true, reason: "option_selected", strategy };
}

async function fillElementPlus(
  page: Page,
  root: Locator,
  expectedValue: string,
): Promise<DropdownFillResult> {
  const trigger = root
    .locator(".el-select__wrapper, .el-select__selection, .el-input")
    .first();
  await ((await trigger.count()) > 0 ? trigger : root).click();

  const popup = page.locator(".el-select-dropdown:visible");
  await popup.first().waitFor({ state: "visible", timeout: POPUP_TIMEOUT_MS });
  return clickMatchingOption(
    page.locator(
      ".el-select-dropdown:visible .el-select-dropdown__item:not(.is-disabled)",
    ),
    expectedValue,
    "element-plus",
  );
}

async function fillAntDesign(
  page: Page,
  root: Locator,
  expectedValue: string,
): Promise<DropdownFillResult> {
  const trigger = root.locator(".ant-select-selector").first();
  await ((await trigger.count()) > 0 ? trigger : root).click();

  const popup = page.locator(".ant-select-dropdown:visible");
  await popup.first().waitFor({ state: "visible", timeout: POPUP_TIMEOUT_MS });
  return clickMatchingOption(
    page.locator(
      ".ant-select-dropdown:visible .ant-select-item-option:not(.ant-select-item-option-disabled)",
    ),
    expectedValue,
    "ant-design",
  );
}

async function fillAria(
  page: Page,
  combobox: Locator,
  expectedValue: string,
): Promise<DropdownFillResult> {
  await combobox.click();
  await page.waitForTimeout(100);
  return clickMatchingOption(
    page.locator('[role="option"]:visible:not([aria-disabled="true"])'),
    expectedValue,
    "aria",
  );
}

async function fillNativeSelect(
  locator: Locator,
  expectedValue: string,
): Promise<DropdownFillResult> {
  const options = locator.locator("option");
  const optionTexts = await options.allTextContents();
  const index = findMatchingOptionIndex(optionTexts, expectedValue);
  if (index < 0) {
    return { success: false, reason: "option_not_found", strategy: "native-select" };
  }

  await locator.selectOption({ index });
  return { success: true, reason: "option_selected", strategy: "native-select" };
}

/** A scanner label may resolve to a wrapper; use its real select descendant. */
async function findNativeSelect(locator: Locator): Promise<Locator | null> {
  const tagName = await locator.evaluate((element) => element.tagName.toLowerCase()).catch(() => "");
  if (tagName === "select") return locator;
  const descendant = locator.locator("select").first();
  if (await descendant.count().catch(() => 0)) return descendant;
  const ancestor = locator.locator("xpath=ancestor-or-self::select[1]");
  return await ancestor.count().catch(() => 0) ? ancestor.first() : null;
}

async function fill(
  page: Page,
  locator: Locator,
  expectedValue: string,
): Promise<DropdownFillResult> {
  if (!normalizeText(expectedValue)) {
    return { success: false, reason: "empty_value", strategy: "none" };
  }

  try {
    const nativeSelect = await findNativeSelect(locator);
    if (nativeSelect) {
      return await fillNativeSelect(nativeSelect, expectedValue);
    }

    const elementPlusRoot = await findClassRoot(locator, "el-select");
    if (elementPlusRoot) {
      return await fillElementPlus(page, elementPlusRoot, expectedValue);
    }

    const antDesignRoot = await findClassRoot(locator, "ant-select");
    if (antDesignRoot) {
      return await fillAntDesign(page, antDesignRoot, expectedValue);
    }

    const ariaCombobox = await findRoleCombobox(locator);
    if (ariaCombobox) {
      return await fillAria(page, ariaCombobox, expectedValue);
    }

    return { success: false, reason: "unsupported_dropdown", strategy: "none" };
  } catch {
    return { success: false, reason: "interaction_failed", strategy: "none" };
  }
}

export const dropdownHandler = { fill };
