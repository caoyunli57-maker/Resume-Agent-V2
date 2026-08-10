import type { Locator, Page } from "playwright";
import { normalizeText } from "./dropdown-handler.js";

export type ComboboxFramework =
  | "aria"
  | "react-select"
  | "ant-design"
  | "arco-design"
  | "element-plus";

export interface ComboboxFillResult {
  success: boolean;
  reason: "option_selected" | "option_not_found" | "combobox_not_found" | "listbox_timeout";
  framework?: ComboboxFramework;
  availableOptions?: string[];
}

export type ComboboxLevelDecider = (optionTexts: string[]) => Promise<string | null>;

const DEFAULT_TIMEOUT_MS = 3_000;

async function classRoot(locator: Locator, classFragment: string): Promise<Locator | null> {
  const root = locator.locator(
    `xpath=ancestor-or-self::*[contains(@class, '${classFragment}')][1]`,
  );
  return await root.count() > 0 ? root.first() : null;
}

export async function resolveComboboxTrigger(
  locator: Locator,
): Promise<{ trigger: Locator; framework: ComboboxFramework } | null> {
  const elementCascader = await classRoot(locator, "el-cascader");
  if (elementCascader) {
    const trigger = elementCascader.locator(".el-input, [role='combobox'], input").first();
    return { trigger: await trigger.count() > 0 ? trigger : elementCascader, framework: "element-plus" };
  }

  const antCascader = await classRoot(locator, "ant-cascader");
  if (antCascader) {
    const trigger = antCascader.locator(".ant-select-selector, [role='combobox'], input").first();
    return { trigger: await trigger.count() > 0 ? trigger : antCascader, framework: "ant-design" };
  }

  const arcoCascader = await classRoot(locator, "arco-cascader");
  if (arcoCascader) {
    const trigger = arcoCascader.locator(".arco-select-view, [role='combobox'], input").first();
    return { trigger: await trigger.count() > 0 ? trigger : arcoCascader, framework: "arco-design" };
  }

  const elementPlus = await classRoot(locator, "el-select");
  if (elementPlus) {
    const trigger = elementPlus.locator(
      ".el-select__wrapper, .el-select__selection, [role='combobox']",
    ).first();
    return { trigger: await trigger.count() > 0 ? trigger : elementPlus, framework: "element-plus" };
  }

  const ant = await classRoot(locator, "ant-select");
  if (ant) {
    const trigger = ant.locator(".ant-select-selector, [role='combobox']").first();
    return { trigger: await trigger.count() > 0 ? trigger : ant, framework: "ant-design" };
  }

  const arco = await classRoot(locator, "arco-select");
  if (arco) {
    const trigger = arco.locator(".arco-select-view, [role='combobox']").first();
    return { trigger: await trigger.count() > 0 ? trigger : arco, framework: "arco-design" };
  }

  const reactSelect = await classRoot(locator, "-control");
  if (reactSelect) {
    const trigger = reactSelect.locator("[role='combobox'], input").first();
    return {
      trigger: await trigger.count() > 0 ? trigger : reactSelect,
      framework: "react-select",
    };
  }

  const role = (await locator.getAttribute("role"))?.toLowerCase();
  const ariaHasPopup = (await locator.getAttribute("aria-haspopup"))?.toLowerCase();
  if (role === "combobox" || ariaHasPopup === "listbox") {
    return { trigger: locator, framework: "aria" };
  }
  const tagName = await locator.evaluate((element) => element.tagName.toLowerCase()).catch(() => "");
  const visibleLabel = normalizeText(
    `${await locator.getAttribute("aria-label") ?? ""} ${await locator.textContent() ?? ""}`,
  );
  if (tagName === "button" && (/^(请)?选择/u.test(visibleLabel) || ariaHasPopup)) {
    return { trigger: locator, framework: "aria" };
  }
  const descendant = locator.locator('[role="combobox"]');
  if (await descendant.count() > 0) return { trigger: descendant.first(), framework: "aria" };
  const ancestor = locator.locator("xpath=ancestor-or-self::*[@role='combobox'][1]");
  if (await ancestor.count() > 0) return { trigger: ancestor.first(), framework: "aria" };
  return null;
}

export function comboboxOptionLocator(page: Page, framework: ComboboxFramework): Locator {
  const frameworkSelectors: Record<ComboboxFramework, string> = {
    "aria": '[role="option"]:visible:not([aria-disabled="true"]), [role="menuitem"]:visible:not([aria-disabled="true"]), [role="radio"]:visible:not([aria-disabled="true"]), [role="treeitem"]:visible:not([aria-disabled="true"]), [role="dialog"]:visible button:visible:not([disabled])',
    "react-select": '[role="option"]:visible, [class*="-option"]:visible',
    "ant-design": '.ant-select-dropdown:visible .ant-select-item-option:not(.ant-select-item-option-disabled), .ant-cascader-menus:visible .ant-cascader-menu-item:not(.ant-cascader-menu-item-disabled), [role="option"]:visible',
    "arco-design": '.arco-select-popup:visible .arco-select-option:not(.arco-select-option-disabled), .arco-cascader-popup:visible .arco-cascader-list-item:not(.arco-cascader-list-item-disabled), [role="option"]:visible',
    "element-plus": '.el-select-dropdown:visible .el-select-dropdown__item:not(.is-disabled), .el-cascader__dropdown:visible .el-cascader-node:not(.is-disabled), [role="option"]:visible',
  };
  return page.locator(frameworkSelectors[framework]);
}

export async function waitForComboboxOptions(options: Locator, timeoutMs: number): Promise<boolean> {
  try {
    await options.first().waitFor({ state: "visible", timeout: timeoutMs });
    return await options.count() > 0;
  } catch {
    return false;
  }
}

export function findComboboxOptionIndex(
  optionTexts: string[],
  expectedValue: string,
): number {
  const expected = normalizeText(expectedValue);
  if (!expected) return -1;
  const normalized = optionTexts.map(normalizeText);
  const exact = normalized.findIndex((text) => text === expected);
  if (exact >= 0) return exact;
  const included = normalized.findIndex((text) =>
    text.length > 0 && (text.includes(expected) || expected.includes(text))
  );
  if (included >= 0) return included;
  const expectedAliases = choiceAliases(expectedValue);
  return optionTexts.findIndex((text) =>
    choiceAliases(text).some((alias) => expectedAliases.includes(alias))
  );
}

/**
 * 级联菜单首层常见的导航占位项（如"根节点"、"全国"、"请选择"）。
 * 点击它们不是选择最终值，而是展开下一层。
 */
const NAV_PLACEHOLDER_PATTERN = /根节点|全国|请选择|请先|加载中|暂无|root|loading/u;

function optionTextsKey(texts: string[]): string {
  return texts.filter(Boolean).join("");
}

function changedOptions(after: string[], before: string[]): boolean {
  return optionTextsKey(after) !== optionTextsKey(before);
}

function expandTargetIndex(texts: string[]): number {
  for (let i = 0; i < texts.length; i++) {
    if (texts[i] && NAV_PLACEHOLDER_PATTERN.test(normalizeText(texts[i]))) return i;
  }
  const firstNonEmpty = texts.findIndex((text) => Boolean(text));
  return firstNonEmpty >= 0 ? firstNonEmpty : 0;
}

/**
 * A cascader can initially expose only one navigation node (for example
 * "全国" / "根节点") before it shows the actual children. This deliberately
 * uses only observed menu shape; it has no field-name or site-specific
 * knowledge.
 */
export function shouldAdvanceSingleCascaderLevel(
  optionTexts: string[],
  expectedValue: string,
): boolean {
  if (findComboboxOptionIndex(optionTexts, expectedValue) >= 0) return false;
  const distinct = [...new Set(optionTexts.filter(Boolean))];
  if (distinct.length === 0) return false;
  if (distinct.length === 1) return true;
  // 多个选项但都不匹配期望值：仅当它们都像导航占位项时才继续展开，
  // 避免把真实选项当导航误点。
  return distinct.length <= 3
    && distinct.every((text) => NAV_PLACEHOLDER_PATTERN.test(text));
}

const EXPANDER_SELECTOR = [
  '[aria-expanded]',
  'button',
  '[class*="expand"]',
  '[class*="arrow"]',
  '[class*="chevron"]',
  '[class*="next"]',
  '[class*="trigger"]',
  'svg',
].join(", ");

/**
 * 点击一个导航节点尝试展开下一层。树/级联的展开方式不同：有的要点行本身，
 * 有的要点行内的展开控件。先点展开控件（无副作用偏好），弹层仍在再点行。
 * 返回展开后的选项文本；未变化或弹层关闭则返回 null。
 */
async function clickOptionToExpand(
  page: Page,
  options: Locator,
  optionIndex: number,
  before: string[],
  timeoutMs: number,
): Promise<string[] | null> {
  const target = options.nth(optionIndex);
  // Tree roots are frequently covered by a row-sized decorative layer. Focus
  // and ArrowRight expand ARIA trees without depending on a pointer hit target.
  await target.scrollIntoViewIfNeeded().catch(() => {});
  await target.focus().catch(() => {});
  await target.press("ArrowRight").catch(() => {});
  await page.waitForTimeout(160);
  if (await waitForComboboxOptions(options, 800)) {
    const afterKeyboard = await readComboboxOptionTexts(options);
    if (changedOptions(afterKeyboard, before)) return afterKeyboard;
  }
  const expander = target.locator(EXPANDER_SELECTOR).first();
  if (await expander.count().catch(() => 0) > 0) {
    await expander.click({ timeout: 900 }).catch(async () => {
      await expander.click({ force: true, timeout: 900 }).catch(() => {});
    });
    await page.waitForTimeout(160);
    if (await waitForComboboxOptions(options, 800)) {
      const after = await readComboboxOptionTexts(options);
      if (changedOptions(after, before)) return after;
    }
  }
  if (await waitForComboboxOptions(options, 800)) {
    await target.click({ timeout: 900 }).catch(async () => {
      await target.click({ force: true, timeout: 900 }).catch(() => {});
    });
    await page.waitForTimeout(160);
    if (await waitForComboboxOptions(options, 800)) {
      const after = await readComboboxOptionTexts(options);
      if (changedOptions(after, before)) return after;
    }
  }
  return null;
}

/** Values such as `四川省/德阳市` describe a multi-column cascader path. */
export function splitChoicePath(value: string): string[] {
  return value.split(/\s*(?:\/|>|｜|\|)\s*/u).map((part) => part.trim()).filter(Boolean);
}

function choiceAliases(value: string): string[] {
  const normalized = normalizeText(value).toLowerCase();
  const aliases = new Set<string>([normalized]);
  const administrative = normalized.replace(
    /(壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|自治州|地区|盟|省|市|区|县)$/u,
    "",
  );
  if (administrative) aliases.add(administrative);
  if (normalized.endsWith("族") && normalized.length > 1) aliases.add(normalized.slice(0, -1));

  if (/^(手机|手机号|移动电话|中国大陆手机)$/u.test(normalized)) {
    ["手机", "手机号", "移动电话", "中国大陆手机"].forEach((item) => aliases.add(item));
  }
  if (/(中国大陆|大陆|\+86)/u.test(normalized) && /(手机|电话|号码|\+86)/u.test(normalized)) {
    aliases.add("手机");
    aliases.add("中国大陆手机");
  }
  if (/^(身份证|居民身份证|中华人民共和国居民身份证)$/u.test(normalized)) {
    ["身份证", "居民身份证", "中华人民共和国居民身份证"].forEach((item) => aliases.add(item));
  }
  if (/^(中国|中华人民共和国)$/u.test(normalized)) {
    ["中国", "中华人民共和国"].forEach((item) => aliases.add(item));
  }
  if (/^(中共党员|中国共产党党员)$/u.test(normalized)) {
    ["中共党员", "中国共产党党员"].forEach((item) => aliases.add(item));
  }
  if (/^(中共预备党员|预备党员|中国共产党预备党员)$/u.test(normalized)) {
    ["中共预备党员", "预备党员", "中国共产党预备党员"].forEach((item) => aliases.add(item));
  }
  return [...aliases].filter(Boolean);
}

export function comboboxTextMatches(actual: string, expected: string): boolean {
  return findComboboxOptionIndex([actual], expected) === 0;
}

export async function readComboboxOptionTexts(options: Locator): Promise<string[]> {
  const textContents = await options.allTextContents();
  const count = await options.count();
  const values: string[] = [];
  for (let index = 0; index < count; index++) {
    const option = options.nth(index);
    let text = textContents[index]?.trim() ?? "";
    if (!text) text = (await option.getAttribute("aria-label"))?.trim() ?? "";
    if (!text) text = (await option.getAttribute("title"))?.trim() ?? "";
    if (!text) text = (await option.getAttribute("data-value"))?.trim() ?? "";
    values.push(text);
  }
  return values;
}

export async function fillCombobox(
  page: Page,
  locator: Locator,
  expectedValue: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  decideLevel?: ComboboxLevelDecider,
): Promise<ComboboxFillResult> {
  const path = splitChoicePath(expectedValue);
  if (path.length === 0) {
    return { success: false, reason: "option_not_found" };
  }
  const resolved = await resolveComboboxTrigger(locator).catch(() => null);
  if (!resolved) return { success: false, reason: "combobox_not_found" };

  await resolved.trigger.click().catch(() => {});
  const options = comboboxOptionLocator(page, resolved.framework);
  if (!await waitForComboboxOptions(options, timeoutMs)) {
    return { success: false, reason: "listbox_timeout", framework: resolved.framework };
  }

  for (let segmentIndex = 0; segmentIndex < path.length; segmentIndex++) {
    if (segmentIndex > 0 && !await waitForComboboxOptions(options, timeoutMs)) {
      return { success: false, reason: "listbox_timeout", framework: resolved.framework };
    }
    let texts = await readComboboxOptionTexts(options);
    let index = findComboboxOptionIndex(texts, path[segmentIndex]);

    // Some cascaders start at a single root/navigation item (e.g. "根节点"/"全国").
    // Advance only when the menu visibly changes; otherwise leave the field alone.
    for (let depth = 0; index < 0 && depth < 4 && shouldAdvanceSingleCascaderLevel(texts, path[segmentIndex]); depth++) {
      const before = texts;
      // Menus from different UI libraries use either hover or click to expose
      // a child column. Prefer the non-mutating hover probe first.
      await options.first().hover().catch(() => {});
      await page.waitForTimeout(120);
      const hoveredTexts = await readComboboxOptionTexts(options);
      if (changedOptions(hoveredTexts, before)) {
        texts = hoveredTexts;
        index = findComboboxOptionIndex(texts, path[segmentIndex]);
        if (index >= 0) break;
        continue;
      }
      // Click to expand: prefer the in-row expander (tree nodes), then the row
      // itself (cascader columns). Returns the expanded menu or null.
      const expanded = await clickOptionToExpand(
        page,
        options,
        expandTargetIndex(before),
        before,
        timeoutMs,
      );
      if (expanded) {
        texts = expanded;
        index = findComboboxOptionIndex(texts, path[segmentIndex]);
        if (index >= 0) break;
        continue;
      }
      break;
    }
    if (index < 0) {
      // A semantic value such as “手机” may be behind a region layer. During
      // confirmed filling, ask the constrained decision API to select only one
      // observed branch, then perceive the next menu level and repeat.
      for (let level = 0; level < 4 && decideLevel; level++) {
        const selectedText = await decideLevel(texts.filter(Boolean));
        const selectedIndex = selectedText === null
          ? -1
          : findComboboxOptionIndex(texts, selectedText);
        if (selectedIndex < 0) break;
        const before = texts.filter(Boolean).join("\u0001");
        await options.nth(selectedIndex).click();
        await page.waitForTimeout(150);
        if (!await waitForComboboxOptions(options, timeoutMs)) {
          return { success: true, reason: "option_selected", framework: resolved.framework };
        }
        const nextTexts = await readComboboxOptionTexts(options);
        if (!nextTexts.filter(Boolean).length || nextTexts.filter(Boolean).join("\u0001") === before) {
          return { success: true, reason: "option_selected", framework: resolved.framework };
        }
        texts = nextTexts;
        index = findComboboxOptionIndex(texts, path[segmentIndex]);
        if (index >= 0) break;
      }
    }
    if (index < 0) {
      await page.keyboard?.press?.("Escape").catch(() => {});
      return {
        success: false,
        reason: "option_not_found",
        framework: resolved.framework,
        availableOptions: texts.filter(Boolean).slice(0, 12),
      };
    }
    await options.nth(index).click();
    if (segmentIndex < path.length - 1) await page.waitForTimeout(150);
  }
  return { success: true, reason: "option_selected", framework: resolved.framework };
}

/** Opens a list only long enough to perceive its current choices, then closes it. */
export async function probeComboboxOptions(
  page: Page,
  locator: Locator,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ success: boolean; framework?: ComboboxFramework; texts: string[]; reason?: string }> {
  const resolved = await resolveComboboxTrigger(locator).catch(() => null);
  if (!resolved) return { success: false, texts: [], reason: "combobox_not_found" };
  try {
    await resolved.trigger.click();
    const options = comboboxOptionLocator(page, resolved.framework);
    if (!await waitForComboboxOptions(options, timeoutMs)) {
      return { success: false, framework: resolved.framework, texts: [], reason: "listbox_timeout" };
    }
    const texts = (await readComboboxOptionTexts(options)).filter(Boolean);
    return { success: texts.length > 0, framework: resolved.framework, texts, reason: texts.length ? undefined : "empty_options" };
  } finally {
    await page.keyboard?.press?.("Escape").catch(() => {});
  }
}

export const comboboxHandler = { fill: fillCombobox };
