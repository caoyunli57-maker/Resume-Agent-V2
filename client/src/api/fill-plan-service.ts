import type { PageScanResult } from "../browser/page-parser.js";
import { config } from "../config/config.js";
import { generateDeepSeekFillPlan } from "./deepseek-fill-plan.js";
import { generateFillPlan as generateLegacyFillPlan, type FillPlanResponse } from "./server-client.js";

export async function generateFillPlan(scanResult: PageScanResult): Promise<FillPlanResponse> {
  if (config.ai.provider === "legacy-server") {
    console.log("[provider] legacy-server：使用原 Linux/Qwen 服务。");
    return generateLegacyFillPlan(scanResult);
  }
  console.log(`[provider] deepseek：${config.ai.deepseek.model}，个人资料保持在本地。`);
  return generateDeepSeekFillPlan(scanResult);
}
