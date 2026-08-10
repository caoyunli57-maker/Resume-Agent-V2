import type { Locator, Page } from "playwright";
import { basename } from "node:path";
import { optionTextMatches } from "./dropdown-handler.js";
import { comboboxTextMatches, splitChoicePath } from "./combobox-handler.js";
import { normalizeDate, type DateControlHint } from "./date-normalizer.js";
import { resolveFileInput } from "./file-upload-handler.js";
import { resolveRichTextEditor } from "./rich-text-handler.js";

export interface FillVerificationResult {
  success: boolean;
  actual: string;
  reason: string;
}

export interface DropdownVerificationResult {
  success: boolean;
  actualLength: number;
  reason: string;
}

export type ComboboxVerificationResult = DropdownVerificationResult;

export interface FileUploadVerificationResult {
  success: boolean;
  fileCount: number;
  actualNameLength: number;
  reason: string;
}

export interface DateVerificationResult {
  success: boolean;
  actualLength: number;
  reason: string;
}

export interface RichTextVerificationResult {
  success: boolean;
  verified: boolean;
  actualLength: number;
  reason: string;
}

/** Verify rich text without returning or logging its contents. */
export async function verifyRichTextValue(
  page: Page,
  locator: Locator,
  expectedValue: string,
): Promise<RichTextVerificationResult> {
  try {
    await page.waitForTimeout(VERIFY_WAIT_MS);
    const resolved = await resolveRichTextEditor(locator);
    if (!resolved.supported || !resolved.editable) {
      return {
        success: false,
        verified: false,
        actualLength: 0,
        reason: resolved.reason,
      };
    }

    const actual = await resolved.editable.evaluate((element) =>
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
        ? element.value
        : (element.textContent ?? ""),
    );
    const success = actual === expectedValue;
    return {
      success,
      verified: success,
      actualLength: actual.length,
      reason: success ? "rich text matches expected value" : "rich text does not match expected value",
    };
  } catch (error) {
    return {
      success: false,
      verified: false,
      actualLength: 0,
      reason: `rich_text_verification_failed: ${(error as Error).message}`,
    };
  }
}

const VERIFY_WAIT_MS = 100;
const TEXT_INPUT_TYPES = new Set([
  "text",
  "email",
  "tel",
  "number",
  "search",
  "url",
]);

export function normalizeComparableText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

/**
 * Verify a completed fill by reading the control's DOM value.
 * Only text-like input elements and textarea elements are supported.
 */
export async function verifyFill(
  page: Page,
  locator: Locator,
  expectedValue: string,
): Promise<FillVerificationResult> {
  try {
    await page.waitForTimeout(VERIFY_WAIT_MS);

    const valueState = await locator.evaluate((element) => {
      const tagName = element.tagName.toLowerCase();

      if (tagName === "input") {
        const input = element as HTMLInputElement;
        return { tagName, inputType: input.type.toLowerCase(), actual: input.value };
      }

      if (tagName === "textarea") {
        const textarea = element as HTMLTextAreaElement;
        return { tagName, inputType: "textarea", actual: textarea.value };
      }

      return { tagName, inputType: "", actual: "" };
    });

    const supported =
      valueState.tagName === "textarea" ||
      (valueState.tagName === "input" && TEXT_INPUT_TYPES.has(valueState.inputType));

    if (!supported) {
      return {
        success: false,
        actual: valueState.actual,
        reason: `unsupported element: ${valueState.tagName}${
          valueState.inputType ? `[type=${valueState.inputType}]` : ""
        }`,
      };
    }

    if (normalizeComparableText(valueState.actual) !== normalizeComparableText(expectedValue)) {
      return {
        success: false,
        actual: valueState.actual,
        reason: "actual value does not match expected value",
      };
    }

    return {
      success: true,
      actual: valueState.actual,
      reason: "value matches expected value",
    };
  } catch (error) {
    return {
      success: false,
      actual: "",
      reason: `verification failed: ${(error as Error).message}`,
    };
  }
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

async function firstText(locator: Locator): Promise<string> {
  if ((await locator.count()) === 0) return "";
  return (await locator.first().textContent())?.trim() ?? "";
}

export async function verifyDropdownValue(
  page: Page,
  locator: Locator,
  expectedValue: string,
): Promise<DropdownVerificationResult> {
  try {
    await page.waitForTimeout(VERIFY_WAIT_MS);

    const tagName = await locator.evaluate((element) => element.tagName.toLowerCase());
    let displayedText = "";

    if (tagName === "select") {
      displayedText = await locator.evaluate((element) => {
        const select = element as HTMLSelectElement;
        return select.selectedOptions[0]?.textContent?.trim() ?? "";
      });
    } else {
      const elementPlusRoot = await findClassRoot(locator, "el-select");
      if (elementPlusRoot) {
        displayedText = await firstText(
          elementPlusRoot.locator(".el-select__selected-item, .el-select__tags-text"),
        );
      }

      if (!displayedText) {
        const antDesignRoot = await findClassRoot(locator, "ant-select");
        if (antDesignRoot) {
          displayedText = await firstText(
            antDesignRoot.locator(".ant-select-selection-item"),
          );
        }
      }

      if (!displayedText) {
        displayedText = (await locator.getAttribute("aria-valuetext"))?.trim() ?? "";
      }

      if (!displayedText) {
        const role = (await locator.getAttribute("role"))?.toLowerCase();
        if (role === "combobox") {
          displayedText = (await locator.textContent())?.trim() ?? "";
        }
      }

      if (!displayedText) {
        displayedText = await firstText(
          page.locator('[role="option"][aria-selected="true"]:visible'),
        );
      }
    }

    if (!displayedText) {
      return { success: false, actualLength: 0, reason: "selected_value_not_found" };
    }

    return {
      success: optionTextMatches(displayedText, expectedValue),
      actualLength: displayedText.length,
      reason: optionTextMatches(displayedText, expectedValue)
        ? "selected value matches expected value"
        : "selected value does not match expected value",
    };
  } catch {
    return { success: false, actualLength: 0, reason: "dropdown_verification_failed" };
  }
}

export async function verifyComboboxValue(
  page: Page,
  locator: Locator,
  expectedValue: string,
): Promise<ComboboxVerificationResult> {
  try {
    await page.waitForTimeout(VERIFY_WAIT_MS);
    const candidates: string[] = [];
    const add = (value: string | null | undefined) => {
      const text = value?.trim() ?? "";
      if (text) candidates.push(text);
    };

    add(await locator.getAttribute("aria-valuetext"));
    add(await locator.textContent());
    const inputValue = await locator.evaluate((element) =>
      element instanceof HTMLInputElement ? element.value : ""
    ).catch(() => "");
    add(inputValue);

    const root = locator.locator(
      "xpath=ancestor-or-self::*[contains(@class,'ant-select') or contains(@class,'arco-select') or contains(@class,'el-select') or contains(@class,'-control')][1]",
    );
    if (await root.count() > 0) {
      add(await firstText(root.locator(
        ".ant-select-selection-item, .arco-select-view-value, " +
        ".el-select__selected-item, .react-select__single-value, [class*='singleValue']",
      )));
    }
    add(await firstText(page.locator('[role="option"][aria-selected="true"]')));

    const expectedCandidates = [expectedValue, ...splitChoicePath(expectedValue).reverse()];
    const matched = candidates.find((text) =>
      expectedCandidates.some((expected) => comboboxTextMatches(text, expected))
    );
    if (matched) {
      return {
        success: true,
        actualLength: matched.length,
        reason: "selected value matches expected value",
      };
    }
    const actualLength = candidates.reduce((max, text) => Math.max(max, text.length), 0);
    return {
      success: false,
      actualLength,
      reason: actualLength > 0
        ? "selected value does not match expected value"
        : "selected_value_not_found",
    };
  } catch {
    return { success: false, actualLength: 0, reason: "combobox_verification_failed" };
  }
}

export async function verifyFileUpload(
  page: Page,
  locator: Locator,
  expectedPath: string,
  timeoutMs = 5_000,
): Promise<FileUploadVerificationResult> {
  try {
    await page.waitForTimeout(VERIFY_WAIT_MS);
    const resolved = await resolveFileInput(page, locator);
    if (!resolved) {
      return {
        success: false,
        fileCount: 0,
        actualNameLength: 0,
        reason: "file_input_not_found",
      };
    }
    const expectedName = basename(expectedPath);
    let lastState = { count: 0, firstName: "" };
    const deadline = Date.now() + timeoutMs;
    let firstAttempt = true;
    while (firstAttempt || Date.now() < deadline) {
      firstAttempt = false;
      lastState = await resolved.input.evaluate((element) => {
        const input = element as HTMLInputElement;
        return {
          count: input.files?.length ?? 0,
          firstName: input.files?.item(0)?.name ?? "",
        };
      });
      if (lastState.count === 1 && lastState.firstName === expectedName) {
        return {
          success: true,
          fileCount: 1,
          actualNameLength: lastState.firstName.length,
          reason: "file selection verified",
        };
      }

      const uploadName = page.locator(
        ".ant-upload-list-item-name, .el-upload-list__item-name, " +
        ".arco-upload-list-item-name, [data-testid*='upload']",
      ).filter({ hasText: expectedName });
      const componentMatch = await uploadName.count().catch(() => 0) > 0;
      const pageMatch = typeof (page as Page & { getByText?: unknown }).getByText === "function"
        ? await page.getByText(expectedName, { exact: false }).count().catch(() => 0) > 0
        : false;
      if (componentMatch || pageMatch) {
        return {
          success: true,
          fileCount: 1,
          actualNameLength: expectedName.length,
          reason: "uploaded file name is displayed",
        };
      }
      await page.waitForTimeout(100);
    }
    return {
      success: false,
      fileCount: lastState.count,
      actualNameLength: lastState.firstName.length,
      reason: "selected file does not match expected file",
    };
  } catch {
    return {
      success: false,
      fileCount: 0,
      actualNameLength: 0,
      reason: "file_verification_failed",
    };
  }
}

export async function verifyDateValue(
  page: Page,
  locator: Locator,
  expectedValue: string,
  controlHint: DateControlHint,
): Promise<DateVerificationResult> {
  try {
    await page.waitForTimeout(VERIFY_WAIT_MS);
    const expected = normalizeDate(expectedValue, controlHint);
    if (!expected.success) {
      return { success: false, actualLength: 0, reason: expected.reason };
    }

    let actual = await locator.evaluate((element) =>
      element instanceof HTMLInputElement ? element.value : ""
    );
    if (!actual) {
      const elementRoot = await findClassRoot(locator, "el-date-editor");
      const antRoot = await findClassRoot(locator, "ant-picker");
      const input = (elementRoot ?? antRoot)?.locator("input").first();
      if (input && (await input.count()) > 0) actual = await input.inputValue();
    }
    if (!actual) actual = (await locator.getAttribute("aria-valuetext")) ?? "";

    const normalizedActual = normalizeDate(actual, controlHint);
    if (!normalizedActual.success) {
      return {
        success: false,
        actualLength: actual.length,
        reason: "actual_date_format_unsupported",
      };
    }
    const success = normalizedActual.value === expected.value;
    return {
      success,
      actualLength: actual.length,
      reason: success
        ? "date value matches expected value"
        : "date value does not match expected value",
    };
  } catch {
    return { success: false, actualLength: 0, reason: "date_verification_failed" };
  }
}
