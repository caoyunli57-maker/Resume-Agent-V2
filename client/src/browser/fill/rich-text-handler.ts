import type { Frame, Locator, Page } from "playwright";
import type { LocatorInfo } from "../page-parser.js";

export type RichTextStrategy =
  | "contenteditable"
  | "iframe"
  | "quill"
  | "tinymce"
  | "wangeditor"
  | "draftjs"
  | "unsupported";

export interface RichTextDetectionResult {
  supported: boolean;
  strategy: RichTextStrategy;
  reason: string;
}

export interface RichTextFillResult extends RichTextDetectionResult {
  success: boolean;
}

interface ResolvedEditor extends RichTextDetectionResult {
  editable: Locator | null;
}

const EDITABLE_SELECTOR = [
  '[contenteditable="true"]',
  ".ql-editor",
  ".w-e-text",
  ".DraftEditor-editorContainer [contenteditable='true']",
].join(", ");

async function elementMetadata(locator: Locator): Promise<{
  tag: string;
  editable: boolean;
  className: string;
  inTinyMce: boolean;
}> {
  return locator.evaluate((element) => ({
    tag: element.tagName.toLowerCase(),
    editable: element.getAttribute("contenteditable") === "true",
    className: (element.getAttribute("class") ?? "").toString(),
    inTinyMce: Boolean(element.closest(".tox-edit-area, .tox-tinymce")),
  }));
}

function strategyFromMetadata(metadata: Awaited<ReturnType<typeof elementMetadata>>): RichTextStrategy {
  if (metadata.inTinyMce) return "tinymce";
  if (/\bql-editor\b/u.test(metadata.className)) return "quill";
  if (/\bw-e-text\b/u.test(metadata.className)) return "wangeditor";
  if (/\bDraftEditor/u.test(metadata.className)) return "draftjs";
  if (metadata.tag === "iframe") return "iframe";
  return "contenteditable";
}

/** Resolve the actual editable node without mutating page content. */
export async function resolveRichTextEditor(locator: Locator): Promise<ResolvedEditor> {
  try {
    const metadata = await elementMetadata(locator);
    if (metadata.tag === "iframe") {
      const body = locator.contentFrame().locator("body").first();
      if (await body.count()) {
        return {
          supported: true,
          strategy: metadata.inTinyMce ? "tinymce" : "iframe",
          reason: "iframe editable body found",
          editable: body,
        };
      }
    }

    if (metadata.editable || /\b(ql-editor|w-e-text|DraftEditor)/u.test(metadata.className)) {
      return {
        supported: true,
        strategy: strategyFromMetadata(metadata),
        reason: "editable element found",
        editable: locator,
      };
    }

    const iframe = locator.locator("iframe").first();
    if (await iframe.count()) {
      const iframeMetadata = await elementMetadata(iframe);
      const body = iframe.contentFrame().locator("body").first();
      if (await body.count()) {
        return {
          supported: true,
          strategy: iframeMetadata.inTinyMce ? "tinymce" : "iframe",
          reason: "nested iframe editable body found",
          editable: body,
        };
      }
    }

    const editable = locator.locator(EDITABLE_SELECTOR).first();
    if (await editable.count()) {
      const childMetadata = await elementMetadata(editable);
      return {
        supported: true,
        strategy: strategyFromMetadata(childMetadata),
        reason: "nested editable element found",
        editable,
      };
    }
  } catch (error) {
    return {
      supported: false,
      strategy: "unsupported",
      reason: `detection_failed: ${(error as Error).message}`,
      editable: null,
    };
  }

  return {
    supported: false,
    strategy: "unsupported",
    reason: "unsupported_element",
    editable: null,
  };
}

export async function detectRichTextEditor(locator: Locator): Promise<RichTextDetectionResult> {
  const { editable: _editable, ...result } = await resolveRichTextEditor(locator);
  return result;
}

function escapeAttribute(value: string): string {
  return value.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"');
}

function candidatesForContext(context: Page | Frame, info: LocatorInfo): Locator[] {
  const candidates: Locator[] = [];
  if (info.id) candidates.push(context.locator(`[id="${escapeAttribute(info.id)}"]`));
  if (info.name) candidates.push(context.locator(`[name="${escapeAttribute(info.name)}"]`));
  if (info.label) candidates.push(context.getByLabel(info.label, { exact: false }));
  if (info.placeholder) candidates.push(context.getByPlaceholder(info.placeholder));
  // XPath is precise for editors that otherwise have a broad `div` CSS fallback.
  if (info.xpath) candidates.push(context.locator(info.xpath));
  if (info.css) candidates.push(context.locator(info.css));
  return candidates;
}

/** Locate rich text fields in the main document or a scanned child frame. */
export async function resolveRichTextLocator(
  page: Page,
  info: LocatorInfo,
): Promise<Locator | null> {
  for (const frame of page.frames()) {
    for (const candidate of candidatesForContext(frame, info)) {
      try {
        if (await candidate.count()) {
          const first = candidate.first();
          if ((await resolveRichTextEditor(first)).supported) return first;
        }
      } catch {
        // Try the next stable locator candidate.
      }
    }
  }
  return null;
}

async function typeLikeUser(editable: Locator, value: string): Promise<void> {
  try {
    await editable.fill(value);
  } catch {
    await editable.click();
    await editable.pressSequentially(value);
  }
}

export async function executeRichTextFill(
  _page: Page,
  locator: Locator,
  value: string,
): Promise<RichTextFillResult> {
  const resolved = await resolveRichTextEditor(locator);
  if (!resolved.supported || !resolved.editable) {
    return { success: false, ...resolved };
  }

  try {
    await typeLikeUser(resolved.editable, value);
    return { success: true, supported: true, strategy: resolved.strategy, reason: "filled" };
  } catch (error) {
    return {
      success: false,
      supported: true,
      strategy: resolved.strategy,
      reason: `fill_failed: ${(error as Error).message}`,
    };
  }
}

export const richTextHandler = {
  detect: detectRichTextEditor,
  fill: executeRichTextFill,
};
