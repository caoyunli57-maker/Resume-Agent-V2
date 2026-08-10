import { ok, strictEqual } from "node:assert";
import { chromium } from "playwright";
import { generateFillPlan } from "../../api/server-client.js";
import { parsePage } from "../page-parser.js";
import { executeFillPlan } from "./fill-executor.js";

const questions = [
  ["您是否有亲属或朋友在本公司任职", "has_relatives_or_close_contacts_at_employer"],
  ["您是否同时从事其他全职或兼职工作", "has_other_full_or_part_time_job"],
  ["您是否投资、持股或经营任何公司企业", "has_investment_or_profit_entity"],
  ["您的亲属或朋友是否在竞争企业、客户或供应商任职", "has_relatives_or_close_contacts_at_competitor_or_customer"],
  ["您是否存在实际或潜在的利益冲突", "has_conflict_of_interest"],
] as const;

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(`<style>input[type=radio]{width:0;height:0;position:absolute}</style><form>
    <div class="form-item"><div class="label">您通过何种方式了解本次校招信息</div><select><option>请选择</option><option>学校就业网</option></select></div>
    ${questions.map(([question], index) => `
    <div class="custom-question-row"><div class="prompt">${question}</div>
      <label>是<input type="radio" name="q${index}" value="是"></label>
      <label>否<input type="radio" name="q${index}" value="否"></label>
    </div>`).join("")}</form>`);
  const scan = await parsePage(page);
  strictEqual(scan.formFields.filter((field) => field.controlHint === "radio").length, 10);
  for (const field of scan.formFields) {
    ok(field.formItem?.label, "radio must retain its parent question");
    if (field.label === "否") strictEqual(field.locator.nameIndex, 1);
  }
  const declarations = Object.fromEntries(questions.map(([, key]) => [key, false]));
  const nativeFetch = globalThis.fetch;
  let modelPostCount = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/profile/basic")) {
      return new Response(JSON.stringify({ declarations }), { status: 200 });
    }
    if (url.endsWith("/generate-fill-plan") && init?.method === "POST") modelPostCount++;
    throw new Error(`unexpected request: ${url}`);
  };
  const startedAt = Date.now();
  const plans = (await generateFillPlan(scan)).fillPlans;
  globalThis.fetch = nativeFetch;
  strictEqual(plans.length, 5);
  strictEqual(modelPostCount, 0, "declaration-only page must bypass Qwen");
  ok(Date.now() - startedAt < 1_000, "declaration fast path should complete locally");
  strictEqual(plans.every((plan) => plan.suggestedValue === "否"), true);
  const results = await executeFillPlan(page, plans, scan.locatorMap, { dryRun: false });
  strictEqual(results.every((result) => result.verified), true);
  strictEqual(await page.locator('input[type="radio"]:checked').count(), 5);
  strictEqual(await page.locator('input[value="是"]:checked').count(), 0);
  console.log("compliance-radio: five cross-company declarations selected and verified as 否");
} finally {
  await browser.close();
}
