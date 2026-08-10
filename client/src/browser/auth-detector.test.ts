import { ok, strictEqual } from "node:assert";
import type { Page } from "playwright";
import { detectLoginState } from "./auth-detector.js";

interface MockPageOptions {
  url?: string;
  title?: string;
  bodyText?: string;
  passwordCount?: number;
  qrCodeCount?: number;
}

function makePage(options: MockPageOptions = {}): Page {
  const {
    url = "https://example.com/resume",
    title = "在线简历",
    bodyText = "编辑个人信息",
    passwordCount = 0,
    qrCodeCount = 0,
  } = options;

  return {
    url: () => url,
    title: async () => title,
    locator: (selector: string) => ({
      innerText: async () => bodyText,
      count: async () =>
        selector === 'input[type="password"]' ? passwordCount : qrCodeCount,
    }),
  } as unknown as Page;
}

async function testAuthenticatedPage(): Promise<void> {
  const state = await detectLoginState(makePage());
  strictEqual(state.authenticated, true);
  strictEqual(state.reason, "未检测到登录页面特征");
}

async function testLoginUrl(): Promise<void> {
  const state = await detectLoginState(
    makePage({ url: "https://example.com/auth/login" }),
  );
  strictEqual(state.authenticated, false);
  ok(state.reason.includes("URL"));
}

async function testLoginTitleAndBody(): Promise<void> {
  const state = await detectLoginState(
    makePage({ title: "账号登录", bodyText: "请扫码或使用微信登录" }),
  );
  strictEqual(state.authenticated, false);
  ok(state.reason.includes("页面标题"));
  ok(state.reason.includes("扫码"));
  ok(state.reason.includes("微信登录"));
}

async function testPasswordInput(): Promise<void> {
  const state = await detectLoginState(makePage({ passwordCount: 1 }));
  strictEqual(state.authenticated, false);
  ok(state.reason.includes("密码输入框"));
}

async function testQrCodeArea(): Promise<void> {
  const state = await detectLoginState(makePage({ qrCodeCount: 1 }));
  strictEqual(state.authenticated, false);
  ok(state.reason.includes("二维码区域"));
}

async function main(): Promise<void> {
  const tests = [
    testAuthenticatedPage,
    testLoginUrl,
    testLoginTitleAndBody,
    testPasswordInput,
    testQrCodeArea,
  ];

  let passed = 0;
  for (const test of tests) {
    await test();
    passed++;
  }

  console.log(`auth-detector: ${passed} passed, 0 failed`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
