import "dotenv/config";

/**
 * 集中配置管理
 *
 * Phase 1.5 更新:
 * - 使用系统 Chrome (channel: "chrome") 替代 Playwright bundled Chromium
 * - browser-data/ 作为独立持久化目录，不污染日常 Chrome profile
 * - debug 输出目录用于保存扫描结果 JSON
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

export const config = {
  // --- 浏览器配置 ---
  browser: {
    /**
     * 使用 Windows 本机安装的 Google Chrome (稳定版)
     *
     * 为什么不用 Playwright bundled Chromium？
     *   1. 系统 Chrome 更接近真实用户环境，减少网站反自动化检测
     *   2. 与用户已有的 Chrome 登录态隔离，避免 Cookie 污染
     *   3. channel 模式下 Playwright 自动定位 chrome.exe
     */
    channel: "chrome" as const,

    /** 独立的浏览器持久化目录 — 专用 profile，与日常 Chrome 完全隔离 */
    userDataDir:
      process.env.RESUME_AGENT_BROWSER_DATA_DIR ?? path.join(PROJECT_ROOT, "browser-data"),

    /** headless: false — Phase 1.5 保持可见，方便人工确认和手动登录 */
    headless: false,

    /**
     * Chrome 启动参数
     * 注意: channel: "chrome" 模式下不使用 Chromium 特有 flag
     */
    args: [
      // 禁用 "Chrome is being controlled by automated software" 信息栏
      "--disable-infobars",
    ],

    /** 默认超时 (ms) */
    timeout: 30_000,

    /** 视口大小 */
    viewport: { width: 1280, height: 900 },
  },

  // --- 调试输出 ---
  debug: {
    /** 扫描结果 JSON 输出目录 */
    outputDir: process.env.RESUME_AGENT_DEBUG_DIR ?? path.join(PROJECT_ROOT, "debug"),
  },

  // --- 服务器配置 ---
  server: {
    /** Linux Agent Server 地址 — 通过环境变量 AGENT_SERVER_URL 覆盖 */
    baseUrl: process.env.AGENT_SERVER_URL ?? "http://localhost:8001",
    /** HTTP 请求超时 (ms) — 300s 兼容 Qwen 首次加载 */
    timeout: 300_000,
  },

  // --- AI Provider（V2 默认直接使用 DeepSeek，无需本地模型服务器） ---
  ai: {
    provider: (process.env.RESUME_AGENT_LLM_PROVIDER ?? "deepseek") as "deepseek" | "legacy-server",
    deepseek: {
      apiKey: process.env.DEEPSEEK_API_KEY ?? "",
      baseUrl: (process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").replace(/\/$/u, ""),
      model: process.env.DEEPSEEK_MODEL ?? "deepseek-v4-flash",
      timeout: Number(process.env.DEEPSEEK_TIMEOUT_MS ?? 60_000),
      maxTokens: Number(process.env.DEEPSEEK_MAX_TOKENS ?? 2_048),
    },
  },

  // --- 本地个人资料（模型只识别字段类型，不接收这些真实值） ---
  profile: {
    directory: process.env.RESUME_AGENT_PROFILE_DIR ?? path.resolve(
      PROJECT_ROOT,
      "..",
      "server",
      "knowledge",
      "examples",
      "profile",
    ),
  },

  // --- 日志 ---
  logLevel: (process.env.LOG_LEVEL as "debug" | "info" | "warn" | "error") ?? "info",
};
