/**
 * 浏览器管理器 — Phase 1.5
 *
 * 变更:
 * - 使用系统 Google Chrome (channel: "chrome") 而非 Playwright bundled Chromium
 * - persistent context 保存到独立的 browser-data/ 目录
 * - 用户手动登录后 Cookie/LocalStorage/Session 自动保留
 *
 * 为什么用 persistent context？
 *   招聘网站登录态通常保存在 Cookie 或 localStorage 中。
 *   persistent context 将它们写入磁盘，浏览器重启后不需重新登录。
 */

import { chromium, type BrowserContext } from "playwright";
import { config } from "../config/config.js";

let context: BrowserContext | null = null;

/**
 * 启动浏览器并返回 persistent context
 * 重复调用会复用已有 context（幂等）
 *
 * channel: "chrome" → 使用 Windows 本机 Google Chrome
 */
export async function launchBrowser(): Promise<BrowserContext> {
  if (context) {
    console.log("[browser-manager] 复用已有浏览器上下文");
    return context;
  }

  console.log("[browser-manager] 启动系统 Google Chrome...");
  console.log(`[browser-manager] channel: ${config.browser.channel}`);
  console.log(`[browser-manager] profile: ${config.browser.userDataDir}`);

  context = await chromium.launchPersistentContext(
    config.browser.userDataDir,
    {
      channel: config.browser.channel,
      headless: config.browser.headless,
      viewport: config.browser.viewport,
      args: config.browser.args,
      ignoreHTTPSErrors: true,
    },
  );

  context.setDefaultTimeout(config.browser.timeout);

  console.log("[browser-manager] Chrome 已启动");
  return context;
}

/**
 * 创建新页面并导航到指定 URL
 */
export async function openPage(url: string) {
  const ctx = await launchBrowser();

  console.log(`[browser-manager] 打开页面: ${url}`);
  const page = await ctx.newPage();

  await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: config.browser.timeout,
  });

  return page;
}

/**
 * 获取当前活跃页面
 */
export async function getActivePage() {
  const ctx = await launchBrowser();
  const pages = ctx.pages();
  if (pages.length === 0) {
    throw new Error("没有打开的页面");
  }
  return pages[pages.length - 1];
}

/**
 * 关闭浏览器
 */
export async function closeBrowser(): Promise<void> {
  if (!context) return;
  console.log("[browser-manager] 关闭浏览器...");
  await context.close();
  context = null;
  console.log("[browser-manager] 浏览器已关闭");
}

export function isBrowserAlive(): boolean {
  return context !== null;
}
