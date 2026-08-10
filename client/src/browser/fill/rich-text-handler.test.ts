import { strictEqual } from "node:assert";
import type { Locator, Page } from "playwright";
import { detectRichTextEditor, richTextHandler } from "./rich-text-handler.js";
import { verifyRichTextValue } from "./fill-verifier.js";

type Kind = "contenteditable" | "iframe" | "quill" | "tinymce" | "unsupported";

interface State {
  kind: Kind;
  actual: string;
}

class MockLocator {
  constructor(private readonly state: State, private readonly key = "target") {}

  async evaluate(fn: (...args: never[]) => unknown): Promise<unknown> {
    const source = fn.toString();
    if (source.includes("tagName.toLowerCase")) {
      const isFrame = this.key === "target" && ["iframe", "tinymce"].includes(this.state.kind);
      return {
        tag: isFrame ? "iframe" : "div",
        editable: this.key === "body" || ["contenteditable", "quill"].includes(this.state.kind),
        className: this.state.kind === "quill" ? "ql-editor" : "",
        inTinyMce: this.state.kind === "tinymce",
      };
    }
    return this.state.actual;
  }

  locator(selector: string): MockLocator {
    if (selector === "iframe") return new MockLocator(this.state, "missing");
    return new MockLocator(this.state, "missing");
  }

  contentFrame(): { locator: (selector: string) => MockLocator } {
    return { locator: () => new MockLocator(this.state, "body") };
  }

  first(): MockLocator { return this; }

  async count(): Promise<number> {
    if (this.key === "missing") return 0;
    if (this.key === "body") return ["iframe", "tinymce"].includes(this.state.kind) ? 1 : 0;
    return 1;
  }

  async fill(value: string): Promise<void> { this.state.actual = value; }
  async click(): Promise<void> {}
  async pressSequentially(value: string): Promise<void> { this.state.actual += value; }
}

function make(kind: Kind): { state: State; locator: Locator; page: Page } {
  const state = { kind, actual: "" };
  return {
    state,
    locator: new MockLocator(state) as unknown as Locator,
    page: { waitForTimeout: async () => {} } as unknown as Page,
  };
}

async function testContenteditable(): Promise<void> {
  const mock = make("contenteditable");
  strictEqual((await detectRichTextEditor(mock.locator)).strategy, "contenteditable");
  strictEqual((await richTextHandler.fill(mock.page, mock.locator, "项目描述")).success, true);
  strictEqual(mock.state.actual, "项目描述");
  strictEqual((await verifyRichTextValue(mock.page, mock.locator, "项目描述")).verified, true);
}

async function testIframe(): Promise<void> {
  const mock = make("iframe");
  strictEqual((await richTextHandler.fill(mock.page, mock.locator, "工作内容")).strategy, "iframe");
  strictEqual(mock.state.actual, "工作内容");
}

async function testQuill(): Promise<void> {
  const mock = make("quill");
  strictEqual((await detectRichTextEditor(mock.locator)).strategy, "quill");
}

async function testTinyMce(): Promise<void> {
  const mock = make("tinymce");
  strictEqual((await detectRichTextEditor(mock.locator)).strategy, "tinymce");
}

async function testUnsupported(): Promise<void> {
  const mock = make("unsupported");
  const result = await richTextHandler.fill(mock.page, mock.locator, "不可填写");
  strictEqual(result.success, false);
  strictEqual(result.reason, "unsupported_element");
}

async function main(): Promise<void> {
  await testContenteditable();
  await testIframe();
  await testQuill();
  await testTinyMce();
  await testUnsupported();
  console.log("rich-text-handler: 5 passed, 0 failed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
