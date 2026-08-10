import "dotenv/config";
import { existsSync } from "node:fs";
import { config } from "./config/config.js";
import { LocalProfileStore } from "./profile/local-profile-store.js";

const profile = new LocalProfileStore();
const deepSeekMode = config.ai.provider === "deepseek";
const checks = [
  { label: "AI Provider", ok: true, detail: config.ai.provider },
  { label: "DeepSeek API Key", ok: !deepSeekMode || Boolean(config.ai.deepseek.apiKey.trim()), detail: deepSeekMode ? (config.ai.deepseek.apiKey ? "已配置" : "未配置") : "不需要" },
  { label: "DeepSeek Model", ok: true, detail: config.ai.deepseek.model },
  { label: "Profile Directory", ok: existsSync(config.profile.directory), detail: profile.describe() },
  { label: "Chrome Data Directory", ok: true, detail: config.browser.userDataDir },
];

console.log("\nRM-V2 CLI 环境检查\n");
for (const check of checks) {
  console.log(`${check.ok ? "✅" : "❌"} ${check.label}: ${check.detail}`);
}
const failed = checks.filter((check) => !check.ok);
if (failed.length > 0) {
  console.log("\n请根据 client/.env.example 补齐配置后再启动。\n");
  process.exitCode = 1;
} else {
  console.log("\n环境已就绪，可以运行 npm run dev。\n");
}
