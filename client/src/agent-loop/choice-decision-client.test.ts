import { strictEqual } from "node:assert";
import { decideAndApplyChoices } from "./choice-decision-client.js";
import type { FillPlanEntry } from "../api/server-client.js";
import type { ChoicePerception } from "./types.js";
import { config } from "../config/config.js";

const entries: FillPlanEntry[] = [{
  elementId: "field-phone-type",
  fieldLabel: "请选择手机号类型",
  fieldType: "basic.phone_type",
  suggestedValue: "手机",
  controlHint: "combobox",
  confidence: 1,
}];

const perceptions: ChoicePerception[] = [{
  elementId: "field-phone-type",
  fieldLabel: "请选择手机号类型",
  interactionKind: "option_list",
  status: "ready",
  options: [
    { optionId: "option-0", text: "中国大陆手机", value: null, hasChildren: false },
    { optionId: "option-1", text: "海外手机", value: null, hasChildren: false },
  ],
}];

async function main(): Promise<void> {
  const originalFetch = globalThis.fetch;
  const originalProvider = config.ai.provider;

  config.ai.provider = "deepseek";
  const privateFallback = await decideAndApplyChoices(entries, perceptions);
  strictEqual(privateFallback.source, "local-fallback");
  strictEqual(privateFallback.entries[0].choice?.optionText, "中国大陆手机");

  config.ai.provider = "legacy-server";
  globalThis.fetch = async () => new Response(JSON.stringify([{
    elementId: "field-phone-type",
    action: "select_option",
    optionId: "option-0",
    confidence: 0.99,
  }]), { status: 200 });
  const model = await decideAndApplyChoices(entries, perceptions);
  strictEqual(model.source, "model");
  strictEqual(model.entries[0].choice?.optionText, "中国大陆手机");

  globalThis.fetch = async () => new Response("not found", { status: 404 });
  const fallback = await decideAndApplyChoices(entries, perceptions);
  strictEqual(fallback.source, "local-fallback");
  strictEqual(fallback.entries[0].choice?.optionText, "中国大陆手机");
  config.ai.provider = originalProvider;
  globalThis.fetch = originalFetch;
  console.log("choice-decision-client: private local choice and legacy model constraint passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
