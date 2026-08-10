import "dotenv/config";

/**
 * Resume-Agent Client 入口 — Phase 1.7
 *
 * 交互式流程:
 *   1. 启动系统 Chrome
 *   2. 用户在浏览器中手动导航到招聘网站简历页面
 *   3. 用户在终端输入 "scan" 触发字段扫描
 *   4. 打印字段列表 + 保存 debug JSON
 *   5. 本地规则/DeepSeek规划 → 本地资料解析 → 自动安全填写
 *   6. 可反复 scan，输入 "quit" 退出
 *
 * 安全边界:
 *   - 只自动填写通过安全策略的字段
 *   - 不自动登录
 *   - 不点击提交
 *   - 不做任何自动化操作
 */

import * as readline from "node:readline";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { launchBrowser, getActivePage, closeBrowser } from "./browser/browser-manager.js";
import {
  parsePage,
  summarizeResult,
  printFieldList,
  printMissingFields,
  type FieldCandidate,
  type PageScanResult,
} from "./browser/page-parser.js";
import { resolveLocator } from "./browser/fill/locator-resolver.js";
import { runSafeFillWorkflow, waitForManualLoginIfNeeded } from "./workflow.js";
import { config } from "./config/config.js";
import { InteractiveInput } from "./interactive-input.js";
import type { Page } from "playwright";

type WaitForInput = (message: string, accepted?: readonly string[]) => Promise<string>;

// ═══════════════════════════════════════════
//  UTF-8 终端编码设置（Windows）
// ═══════════════════════════════════════════

/**
 * 确保 Windows 终端使用 UTF-8 代码页
 * 不影响业务逻辑，仅在 Windows 下执行
 */
function ensureUtf8Console(): void {
  if (process.platform === "win32") {
    try {
      execSync("chcp 65001", { stdio: "ignore" });
    } catch {
      // 静默失败
    }
    process.stdout.setDefaultEncoding?.("utf-8");
  }
}

// ═══════════════════════════════════════════
//  Console helpers
// ═══════════════════════════════════════════

function printBanner(): void {
  console.log("═══════════════════════════════════════════");
  console.log("  Resume-Agent Client v0.3.0 (Phase 1.7)");
  console.log("  Browser Field Scanner");
  console.log("═══════════════════════════════════════════\n");
}

function printHelp(): void {
  console.log("\n可用命令:");
  console.log("  scan    扫描当前页面表单字段");
  console.log("  help    显示本帮助");
  console.log("  quit    关闭浏览器并退出\n");
}

// ═══════════════════════════════════════════
//  Main
// ═══════════════════════════════════════════

async function main(): Promise<void> {
  ensureUtf8Console();
  printBanner();

  // 启动浏览器
  console.log("[main] 启动浏览器...\n");
  const context = await launchBrowser();

  // 用户可能已经有一个空白页，或需要手动打开新标签
  // 获取或等待一个页面
  console.log("┌─────────────────────────────────────────┐");
  console.log("│  请在 Chrome 中手动操作:                │");
  console.log("│  1. 导航到招聘网站                       │");
  console.log("│  2. 登录你的账号                         │");
  console.log("│  3. 进入简历编辑页面                     │");
  console.log("│  4. 回到终端输入 scan                   │");
  console.log("└─────────────────────────────────────────┘\n");

  // 如果当前没有页面，打开一个空白页让用户开始浏览
  try {
    const pages = context.pages();
    if (pages.length === 0) {
      const page = await context.newPage();
      await page.goto("about:blank");
    }
  } catch {
    // 忽略
  }

  printHelp();

  // ── 交互式命令循环 ────────────────────────
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "resume-agent> ",
  });

  const interactiveInput = new InteractiveInput((message) => process.stdout.write(message));
  const waitForInput: WaitForInput = (message, accepted) => interactiveInput.wait(message, accepted);
  let scanInProgress = false;

  console.log("[desktop-state] ready");
  rl.prompt();

  rl.on("line", async (line: string) => {
    if (interactiveInput.consume(line)) return;

    const cmd = line.trim().toLowerCase();

    if (cmd === "quit" || cmd === "exit" || cmd === "q") {
      console.log("[main] 正在退出...");
      rl.close();
      return;
    }

    if (cmd === "help" || cmd === "h") {
      printHelp();
      rl.prompt();
      return;
    }

    if (cmd === "scan" || cmd === "s") {
      if (scanInProgress) {
        console.log("[main] 当前扫描仍在处理中，请等待本次流程完成。");
        return;
      }
      scanInProgress = true;
      console.log("[desktop-state] scanning");
      let outcome: "ready" | "completed" = "ready";
      try {
        outcome = await doScan(waitForInput);
      } finally {
        scanInProgress = false;
        console.log(`[desktop-state] ${outcome}`);
      }
      rl.prompt();
      return;
    }

    if (["continue", "confirm", "cancel", "y", "yes", "n", "no"].includes(cmd)) {
      console.log("[main] 当前阶段不接受此操作，请按界面中已启用的按钮操作。");
      return;
    }

    if (cmd === "") {
      rl.prompt();
      return;
    }

    console.log(`未知命令: "${line.trim()}"。输入 help 查看可用命令。`);
    rl.prompt();
  });

  rl.on("close", async () => {
    console.log("\n[main] 关闭浏览器...");
    await closeBrowser();
    console.log("[main] 再见。");
    process.exit(0);
  });
}

// ═══════════════════════════════════════════
//  扫描逻辑
// ═══════════════════════════════════════════

/**
 * 从扫描到的按钮里找"教育经历"步骤导航按钮（形如 "3. 教育经历"）。
 * 只识别步骤/分区导航，绝不匹配 保存/提交/下一步 等动作按钮。
 */
function findEducationStepButton(buttons: FieldCandidate[]): FieldCandidate | null {
  const isStepLike = (label: string | null | undefined): boolean =>
    Boolean(label) && /^\s*\d+\s*[.、．]\s*/u.test(label ?? "");
  const compact = (label: string | null | undefined): string =>
    (label ?? "").normalize("NFKC").replace(/[\s:：\-—·•]/gu, "").trim();
  const candidates = buttons.filter((button) => {
    const combined = `${button.label ?? ""} ${button.ariaLabel ?? ""} ${button.nearbyText ?? ""}`;
    if (!/教育|education/iu.test(combined)) return false;
    // 排除"添加/新增教育经历"这类表单内动作按钮，只匹配步骤/分区导航。
    const compactLabel = compact(button.label ?? button.ariaLabel);
    if (/^(?:添加|新增|\+)/u.test(compactLabel)) return false;
    return isStepLike(button.label) || isStepLike(button.ariaLabel) || isStepLike(button.nearbyText)
      || compactLabel === "教育经历" || compactLabel === "education";
  });
  if (candidates.length === 0) return null;
  // 优先带编号的步骤按钮（"3. 教育经历"），其次是 tab 型标签。
  const numbered = candidates.find((button) =>
    isStepLike(button.label) || isStepLike(button.ariaLabel) || isStepLike(button.nearbyText),
  );
  return numbered ?? candidates[0];
}

/**
 * 教育经历步骤初始可能为空（只有"+ 添加一项"按钮，没有可填字段）。
 * 找到添加按钮并点击，让第一行教育经历渲染出来，字段才能被扫描到。
 */
const EDUCATION_ADD_LABELS = [
  "添加教育经历",
  "新增教育经历",
  "立即添加",
  "+ 添加一项",
  "+添加一项",
  "添加一项",
  "添加经历",
];

async function tryAddEducationRow(page: Page): Promise<boolean> {
  for (const label of EDUCATION_ADD_LABELS) {
    const candidates = page.getByText(label, { exact: true });
    const count = await candidates.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const candidate = candidates.nth(i);
      if (!await candidate.isVisible().catch(() => false)) continue;
      console.log(`[scan] 教育经历为空，点击添加按钮 “${label}”...`);
      await candidate.click().catch((err) => {
        console.warn(`[scan] 点击添加按钮失败: ${(err as Error).message}`);
      });
      await page.waitForTimeout(1200);
      return true;
    }
  }
  return false;
}

/** 点击"教育经历"步骤，激活对应表单区域。返回是否有点击动作。 */
async function tryActivateEducationStep(
  page: Page,
  scan: PageScanResult,
): Promise<boolean> {
  const button = findEducationStepButton(scan.buttons);
  if (!button) {
    console.log("[scan] 未找到“教育经历”步骤按钮，跳过自动激活。");
    return false;
  }
  const info = scan.locatorMap[button.elementId] ?? button.locator;
  const resolved = await resolveLocator(page, info);
  if (!resolved.found) {
    console.warn("[scan] 教育经历步骤按钮定位失败，跳过自动激活。");
    return false;
  }
  const label = button.label ?? button.ariaLabel ?? "教育经历";
  console.log(`[scan] 表单未渲染，自动点击教育经历步骤 “${label}”...`);
  try {
    await (resolved.locator as ReturnType<Page["locator"]>).click();
  } catch (err) {
    console.warn(`[scan] 点击教育经历步骤失败: ${(err as Error).message}`);
    return false;
  }
  await page.waitForTimeout(1200);
  return true;
}

async function doScan(waitForInput: WaitForInput): Promise<"ready" | "completed"> {
  try {
    console.log("\n[scan] 正在获取当前页面...");
    const page = await getActivePage();

    const currentUrl = page.url();
    // Chrome internal pages (e.g. chrome://new-tab-page/) are not accessible
    // application documents. Trying to parse one leaves the command loop busy
    // and makes a simple wrong-tab selection look like a stalled scan.
    if (!/^https?:\/\//iu.test(currentUrl)) {
      console.log(
        "[scan] 当前不是可扫描的网页：" +
        `${currentUrl || "(无地址)"}。请先在 Chrome 中打开招聘表单页面后再输入 scan。`,
      );
      return "ready";
    }

    console.log(`[scan] 当前页面: ${currentUrl}`);

    await page.waitForLoadState("domcontentloaded").catch(() => {});

    await waitForManualLoginIfNeeded(
      page,
      async () => {
        await waitForInput("登录完成后按 Enter 继续...", ["", "continue"]);
      },
    );

    console.log("[scan] 正在扫描表单字段...\n");

    let result = await parsePage(page);
    // Recruitment sites commonly replace one step of a single-page form with
    // another after a short React transition. A first paint can contain only a
    // shared referral-code input, so wait for the step's real controls before
    // asking the planning service to make a meaningless one-field plan.
    if (result.formFields.length <= 1) {
      console.log("[scan] 当前仅检测到公共字段，正在等待下一页表单渲染...");
      for (let attempt = 0; attempt < 4; attempt++) {
        await page.waitForTimeout(500);
        const retry = await parsePage(page);
        if (retry.formFields.length > result.formFields.length) result = retry;
        if (result.formFields.length > 1) {
          console.log(`[scan] 动态页面已就绪，识别到 ${result.formFields.length} 个字段。`);
          break;
        }
      }
      if (result.formFields.length <= 1 && await tryActivateEducationStep(page, result)) {
        // 教育经历步骤未激活，点击步骤按钮后继续等待表单渲染。
        for (let attempt = 0; attempt < 12; attempt++) {
          await page.waitForTimeout(500);
          const retry = await parsePage(page);
          if (retry.formFields.length > result.formFields.length) result = retry;
          if (result.formFields.length > 1) {
            console.log(`[scan] 教育经历表单已渲染，识别到 ${result.formFields.length} 个字段。`);
            break;
          }
        }
      }
      if (result.formFields.length <= 1 && await tryAddEducationRow(page)) {
        // 教育步骤已激活但为空（无任何教育行），点击"+ 添加一项"补第一行后重扫。
        for (let attempt = 0; attempt < 12; attempt++) {
          await page.waitForTimeout(500);
          const retry = await parsePage(page);
          if (retry.formFields.length > result.formFields.length) result = retry;
          if (result.formFields.length > 1) {
            console.log(`[scan] 已添加教育经历行，识别到 ${result.formFields.length} 个字段。`);
            break;
          }
        }
        if (result.formFields.length <= 1) {
          console.warn(
            `[scan] 已点击添加教育经历，等待 6s 后仍未识别到表单（当前 ${result.formFields.length} 个字段）。`,
          );
        }
      }
      if (result.formFields.length <= 1) {
        const sectionButtons = result.buttons
          .map((button) => button.label ?? "")
          .filter((label) => /^\d+\.\s+/u.test(label));
        if (sectionButtons.length >= 3) {
          console.warn("[scan] 当前区域尚未显示可填写表单；已尝试自动进入教育经历步骤仍无结果，请手动点击“3. 教育经历”后重新 scan。");
        }
      }
    }

    // ── 终端输出 ──────────────────────────
    console.log(summarizeResult(result));
    console.log();

    // ── 遗漏字段报告 ─────────────────────
    printMissingFields(result);

    // ── 字段列表 ─────────────────────────
    if (result.formFields.length === 0) {
      console.log("(未检测到表单字段)\n");
    } else {
      printFieldList(result);
    }

    // ── Section 汇总 ─────────────────────
    const sections: Record<string, number> = {};
    for (const f of result.formFields) {
      const key = f.section.title ?? "(无区域)";
      sections[key] = (sections[key] || 0) + 1;
    }
    console.log("── Section 分布 ──");
    for (const [title, count] of Object.entries(sections)) {
      console.log(`  ${title}: ${count} 个字段`);
    }
    console.log();

    // ── 重复 Group 检测 ────────────────
    const groups = result.formFields.filter((f) => f.group.groupId);
    if (groups.length > 0) {
      console.log("── 重复 Group ──");
      const groupKeys = new Set(groups.map((g) => g.group.groupId));
      for (const gk of groupKeys) {
        const gm = groups.filter((g) => g.group.groupId === gk);
        console.log(`  ${gk}: ${gm.length} 个字段 (共 ${gm[0]?.group.groupTotal || 1} 组)`);
      }
      console.log();
    }

    // ── 保存 debug JSON ───────────────────
    mkdirSync(config.debug.outputDir, { recursive: true });
    const filename = `page-fields-${Date.now()}.json`;
    const outputPath = join(config.debug.outputDir, filename);
    writeFileSync(outputPath, JSON.stringify(result, null, 2), "utf-8");
    console.log(`[scan] 调试 JSON 已保存: ${outputPath}`);

    // ── 进入填表工作流 ───────────────────
    const outcome = await runSafeFillWorkflow(page, result);
    console.log();
    return outcome;
  } catch (err) {
    console.error(`[scan] 扫描失败: ${(err as Error).message}`);
    return "ready";
  }
}

main().catch(async (err) => {
  console.error("[main] 致命错误:", err);
  await closeBrowser();
  process.exit(1);
});
