import { strictEqual } from "node:assert";
import type { Locator, Page } from "playwright";
import {
  comboboxHandler,
  comboboxTextMatches,
  findComboboxOptionIndex,
  shouldAdvanceSingleCascaderLevel,
  splitChoicePath,
} from "./combobox-handler.js";
import { normalizeText } from "./dropdown-handler.js";
import { verifyComboboxValue } from "./fill-verifier.js";

type Framework = "aria" | "react" | "ant" | "arco" | "element" | "none";

interface Scenario {
  framework: Framework;
  options: string[];
  selected: string;
  clickedIndex: number;
  timeout: boolean;
}

class MockLocator {
  constructor(
    private readonly scenario: Scenario,
    private readonly key = "target",
    private readonly index = -1,
  ) {}

  locator(selector: string): MockLocator {
    if (selector.includes("el-cascader")) return new MockLocator(this.scenario, "element-cascader-root");
    if (selector.includes("ant-cascader")) return new MockLocator(this.scenario, "ant-cascader-root");
    if (selector.includes("arco-cascader")) return new MockLocator(this.scenario, "arco-cascader-root");
    if (selector.includes("el-select")) return new MockLocator(this.scenario, "element-root");
    if (selector.includes("ant-select")) return new MockLocator(this.scenario, "ant-root");
    if (selector.includes("arco-select")) return new MockLocator(this.scenario, "arco-root");
    if (selector.includes("-control")) return new MockLocator(this.scenario, "react-root");
    if (selector.includes("@role='combobox'")) return new MockLocator(this.scenario, "aria-root");
    if (selector.includes('[role="combobox"]') || selector.includes("[role='combobox']")) {
      return new MockLocator(this.scenario, "aria-descendant");
    }
    if (selector.includes("selection-item") || selector.includes("singleValue")) {
      return new MockLocator(this.scenario, "selected");
    }
    return new MockLocator(this.scenario, "trigger");
  }

  async count(): Promise<number> {
    const mapping: Record<string, Framework> = {
      "element-root": "element",
      "ant-root": "ant",
      "arco-root": "arco",
      "react-root": "react",
      "aria-root": "aria",
      "element-cascader-root": "element",
      "ant-cascader-root": "ant",
      "arco-cascader-root": "arco",
    };
    if (mapping[this.key]) return this.scenario.framework === mapping[this.key] ? 1 : 0;
    if (this.key === "options") return this.scenario.options.length;
    if (this.key === "aria-descendant") return this.scenario.framework === "aria" ? 1 : 0;
    if (this.key === "selected") return this.scenario.selected ? 1 : 0;
    return 1;
  }

  first(): MockLocator { return this; }
  nth(index: number): MockLocator { return new MockLocator(this.scenario, "option", index); }

  async waitFor(): Promise<void> {
    if (this.scenario.timeout) throw new Error("timeout");
  }

  async click(): Promise<void> {
    if (this.key === "option") {
      this.scenario.clickedIndex = this.index;
      this.scenario.selected = this.scenario.options[this.index] ?? "";
    }
  }

  async allTextContents(): Promise<string[]> { return this.scenario.options; }

  async getAttribute(name: string): Promise<string | null> {
    if (name === "role" && this.scenario.framework === "aria") return "combobox";
    if (name === "aria-haspopup" && this.scenario.framework === "aria") return "listbox";
    if (name === "aria-valuetext") return this.scenario.selected || null;
    return null;
  }

  async textContent(): Promise<string> { return this.scenario.selected; }
  async evaluate(): Promise<string> { return ""; }
}

class MockPage {
  constructor(private readonly scenario: Scenario) {}
  locator(): MockLocator { return new MockLocator(this.scenario, "options"); }
  async waitForTimeout(): Promise<void> {}
}

function mock(framework: Framework, options = ["本科", "硕士研究生", "博士"]): {
  scenario: Scenario;
  page: Page;
  locator: Locator;
} {
  const scenario: Scenario = {
    framework,
    options,
    selected: "",
    clickedIndex: -1,
    timeout: false,
  };
  return {
    scenario,
    page: new MockPage(scenario) as unknown as Page,
    locator: new MockLocator(scenario) as unknown as Locator,
  };
}

async function success(framework: Framework, expectedFramework: string): Promise<void> {
  const item = mock(framework);
  const result = await comboboxHandler.fill(item.page, item.locator, "硕士");
  strictEqual(result.success, true);
  strictEqual(result.framework, expectedFramework);
  strictEqual(item.scenario.clickedIndex, 1);
  const verified = await verifyComboboxValue(item.page, item.locator, "硕士");
  strictEqual(verified.success, true);
}

async function main(): Promise<void> {
  await success("aria", "aria");
  await success("react", "react-select");
  await success("ant", "ant-design");
  await success("arco", "arco-design");
  await success("element", "element-plus");

  const missing = mock("aria", ["本科", "博士"]);
  strictEqual((await comboboxHandler.fill(missing.page, missing.locator, "硕士")).reason, "option_not_found");

  strictEqual(normalizeText("　硕 士\n研究生 "), "硕士研究生");
  strictEqual(findComboboxOptionIndex(["硕士"], "硕士研究生"), 0);
  strictEqual(findComboboxOptionIndex(["中国大陆手机"], "手机"), 0);
  strictEqual(findComboboxOptionIndex(["汉"], "汉族"), 0);
  strictEqual(findComboboxOptionIndex(["中华人民共和国居民身份证"], "身份证"), 0);
  strictEqual(findComboboxOptionIndex(["四川"], "四川省"), 0);
  strictEqual(comboboxTextMatches("预备党员", "中共预备党员"), true);
  strictEqual(splitChoicePath("四川省 / 德阳市 | 旌阳区").join(","), "四川省,德阳市,旌阳区");
  strictEqual(shouldAdvanceSingleCascaderLevel(["全国"], "四川省"), true);
  strictEqual(shouldAdvanceSingleCascaderLevel(["四川省"], "四川省"), false);
  strictEqual(shouldAdvanceSingleCascaderLevel(["全国", "四川省"], "四川省"), false);

  // 专业类别级联：首层只暴露"根节点"
  strictEqual(shouldAdvanceSingleCascaderLevel(["根节点"], "计算机类"), true);
  strictEqual(shouldAdvanceSingleCascaderLevel(["根节点", "全国"], "计算机类"), true);
  strictEqual(shouldAdvanceSingleCascaderLevel(["本科", "硕士"], "计算机类"), false);
  strictEqual(shouldAdvanceSingleCascaderLevel(["根节点"], "根节点"), false);

  const timedOut = mock("aria");
  timedOut.scenario.timeout = true;
  strictEqual((await comboboxHandler.fill(timedOut.page, timedOut.locator, "硕士")).reason, "listbox_timeout");

  const absent = mock("none");
  strictEqual((await comboboxHandler.fill(absent.page, absent.locator, "硕士")).reason, "combobox_not_found");
  console.log("combobox-handler: 22 passed, 0 failed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
