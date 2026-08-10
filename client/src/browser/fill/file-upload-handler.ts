import { existsSync, statSync } from "node:fs";
import { extname } from "node:path";
import type { Locator, Page } from "playwright";

export type FileUploadStrategy =
  | "native-file-input"
  | "hidden-file-input"
  | "associated-file-input";

export interface FileUploadResult {
  success: boolean;
  reason: string;
  strategy?: FileUploadStrategy;
  fileCount: number;
}

const DOCUMENT_EXTENSIONS = new Set([".pdf", ".doc", ".docx"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function isAllowedFile(fieldType: string, filePath: string): boolean {
  const extension = extname(filePath).toLowerCase();
  if (fieldType === "avatar.file") return IMAGE_EXTENSIONS.has(extension);
  if (fieldType === "resume.file") return DOCUMENT_EXTENSIONS.has(extension);
  if (fieldType === "attachment.file") {
    return DOCUMENT_EXTENSIONS.has(extension) || IMAGE_EXTENSIONS.has(extension);
  }
  return false;
}

async function isFileInput(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) =>
    element instanceof HTMLInputElement && element.type.toLowerCase() === "file"
  ).catch(() => false);
}

export async function resolveFileInput(
  page: Page,
  locator: Locator,
): Promise<{ input: Locator; strategy: FileUploadStrategy } | null> {
  if (await isFileInput(locator)) {
    const visible = await locator.isVisible().catch(() => false);
    return {
      input: locator,
      strategy: visible ? "native-file-input" : "hidden-file-input",
    };
  }

  const descendant = locator.locator('input[type="file"]');
  if (await descendant.count() > 0) {
    return { input: descendant.first(), strategy: "associated-file-input" };
  }

  const container = locator.locator(
    "xpath=ancestor::*[.//input[@type='file']][1]",
  );
  if (await container.count() > 0) {
    const input = container.first().locator('input[type="file"]').first();
    if (await input.count() > 0) {
      return { input, strategy: "associated-file-input" };
    }
  }

  const forId = await locator.getAttribute("for").catch(() => null);
  if (forId) {
    const associated = page.locator(`[id=${JSON.stringify(forId)}][type="file"]`);
    if (await associated.count() === 1) {
      return { input: associated, strategy: "associated-file-input" };
    }
  }
  return null;
}

export async function uploadFile(
  page: Page,
  locator: Locator,
  filePath: string,
  fieldType: string,
): Promise<FileUploadResult> {
  if (!filePath || !existsSync(filePath) || !statSync(filePath).isFile()) {
    return { success: false, reason: "file_not_found", fileCount: 0 };
  }
  if (!isAllowedFile(fieldType, filePath)) {
    return { success: false, reason: "file_type_not_allowed", fileCount: 0 };
  }
  const resolved = await resolveFileInput(page, locator);
  if (!resolved) {
    return { success: false, reason: "file_input_not_found", fileCount: 0 };
  }
  try {
    await resolved.input.setInputFiles(filePath);
    return {
      success: true,
      reason: "file_selected",
      strategy: resolved.strategy,
      fileCount: 1,
    };
  } catch {
    return {
      success: false,
      reason: "set_input_files_failed",
      strategy: resolved.strategy,
      fileCount: 0,
    };
  }
}

export const fileUploadHandler = { fill: uploadFile };
