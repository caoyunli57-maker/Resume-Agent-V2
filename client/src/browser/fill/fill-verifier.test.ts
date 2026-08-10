import { ok, strictEqual } from "node:assert";
import type { Locator, Page } from "playwright";
import { verifyFill } from "./fill-verifier.js";

interface ValueState {
  tagName: string;
  inputType: string;
  actual: string;
}

function makePage(): Page {
  return {
    waitForTimeout: async () => {},
  } as unknown as Page;
}

function makeLocator(state: ValueState | Error): Locator {
  return {
    evaluate: async () => {
      if (state instanceof Error) throw state;
      return state;
    },
  } as unknown as Locator;
}

async function testInputValueMatches(): Promise<void> {
  const result = await verifyFill(
    makePage(),
    makeLocator({ tagName: "input", inputType: "text", actual: "张三" }),
    "张三",
  );

  strictEqual(result.success, true);
  strictEqual(result.actual, "张三");
  ok(result.reason.includes("matches"));
}

async function testTextareaValueMismatch(): Promise<void> {
  const result = await verifyFill(
    makePage(),
    makeLocator({ tagName: "textarea", inputType: "textarea", actual: "实际内容" }),
    "期望内容",
  );

  strictEqual(result.success, false);
  strictEqual(result.actual, "实际内容");
  ok(result.reason.includes("does not match"));
}

async function testTextareaWhitespaceNormalization(): Promise<void> {
  const result = await verifyFill(
    makePage(),
    makeLocator({ tagName: "textarea", inputType: "textarea", actual: "第一行 第二行" }),
    "第一行\n第二行",
  );
  strictEqual(result.success, true);
}

async function testUnsupportedControl(): Promise<void> {
  const unsupportedControls: ValueState[] = [
    { tagName: "select", inputType: "", actual: "" },
    { tagName: "input", inputType: "date", actual: "2026-08-06" },
    { tagName: "input", inputType: "radio", actual: "选项" },
    { tagName: "input", inputType: "checkbox", actual: "选项" },
  ];

  for (const state of unsupportedControls) {
    const result = await verifyFill(makePage(), makeLocator(state), "选项");
    strictEqual(result.success, false);
    ok(result.reason.includes("unsupported element"));
  }
}

async function testReadFailure(): Promise<void> {
  const result = await verifyFill(
    makePage(),
    makeLocator(new Error("element detached")),
    "期望值",
  );

  strictEqual(result.success, false);
  strictEqual(result.actual, "");
  ok(result.reason.includes("element detached"));
}

async function main(): Promise<void> {
  const tests = [
    testInputValueMatches,
    testTextareaValueMismatch,
    testTextareaWhitespaceNormalization,
    testUnsupportedControl,
    testReadFailure,
  ];

  for (const test of tests) await test();
  console.log(`fill-verifier: ${tests.length} passed, 0 failed`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
