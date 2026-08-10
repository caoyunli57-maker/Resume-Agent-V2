import { ok, strictEqual } from "node:assert";
import { launchBrowser, openPage, closeBrowser } from "../browser/browser-manager.js";
import { parsePage } from "../browser/page-parser.js";
import { generateFillPlan } from "../api/server-client.js";
import { executeFillPlan } from "../browser/fill/fill-executor.js";

const VALUES: Record<string, string> = {
  "普通描述": "普通文本内容",
  "项目描述": "富文本项目内容",
  "自我评价": "Quill 富文本内容",
  "工作经历": "iframe 富文本内容",
};

async function main(): Promise<void> {
  let page: Awaited<ReturnType<typeof openPage>> | null = null;
  try {
    await launchBrowser();
    page = await openPage("about:blank");
    await page.setContent(`<!doctype html>
      <html><body>
        <label for="plain">普通描述</label>
        <textarea id="plain"></textarea>
        <label for="project">项目描述</label>
        <div id="project" role="textbox" aria-label="项目描述" contenteditable="true"></div>
        <label for="self">自我评价</label>
        <div id="self" class="ql-editor" role="textbox" aria-label="自我评价" contenteditable="true"></div>
        <iframe id="work-frame" title="工作经历"></iframe>
      </body></html>`);
    await page.locator("#work-frame").evaluate((iframe) => {
      const doc = (iframe as HTMLIFrameElement).contentDocument;
      if (!doc) throw new Error("iframe document unavailable");
      doc.open();
      doc.write('<!doctype html><html><body contenteditable="true" role="textbox" aria-label="工作经历"></body></html>');
      doc.close();
    });
    await page.waitForTimeout(100);

    const scan = await parsePage(page);
    const richFields = scan.formFields.filter((field) => field.controlHint === "rich_text");
    ok(richFields.length >= 3, `应扫描到至少 3 个富文本字段，实际 ${richFields.length}`);

    const plans = scan.formFields
      .filter((field) => field.controlHint === "textarea" || field.controlHint === "rich_text")
      .map((field) => ({
        elementId: field.elementId,
        field: field.label ?? field.ariaLabel ?? "富文本",
        field_type: field.controlHint === "rich_text" ? "experience.description" : "meta.description",
        value: VALUES[field.label ?? field.ariaLabel ?? ""] ?? "测试内容",
        confidence: 0.99,
      }));
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => plans,
      text: async () => JSON.stringify(plans),
    }) as Response;

    const response = await generateFillPlan(scan);
    const relevantPlans = response.fillPlans.filter(
      (plan) => plan.controlHint === "textarea" || plan.controlHint === "rich_text",
    );
    const results = await executeFillPlan(page, relevantPlans, scan.locatorMap, { dryRun: false });

    strictEqual(results.length, relevantPlans.length);
    strictEqual(results.filter((result) => result.executed).length, relevantPlans.length);
    strictEqual(results.filter((result) => result.verified).length, relevantPlans.length);
    ok(results.filter((result) => result.strategy === "rich-text").length >= 3);

    console.log(
      `rich-text e2e: fields=${scan.formFields.length}, richText=${richFields.length}, ` +
      `plans=${relevantPlans.length}, verified=${results.filter((result) => result.verified).length}`,
    );
  } finally {
    if (page) await closeBrowser();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
