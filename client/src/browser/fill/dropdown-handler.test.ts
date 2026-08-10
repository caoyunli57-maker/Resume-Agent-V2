import { ok, strictEqual } from "node:assert";
import type { Locator, Page } from "playwright";
import {
  dropdownHandler,
  findMatchingOptionIndex,
  normalizeText,
  optionTextMatches,
} from "./dropdown-handler.js";
import { verifyDropdownValue } from "./fill-verifier.js";

type Framework = "element-plus" | "ant-design" | "aria" | "native" | "none";

interface Scenario {
  framework: Framework;
  options: string[];
  selectedText: string;
  clickedIndex: number | null;
  evaluateCalls: number;
}

class MockLocator {
  constructor(
    private readonly scenario: Scenario,
    private readonly key: string,
    private readonly index = -1,
  ) {}

  locator(selector: string): MockLocator {
    if (this.key === "target") {
      if (selector.includes(" el-select ")) return new MockLocator(this.scenario, "el-root");
      if (selector.includes(" ant-select ")) return new MockLocator(this.scenario, "ant-root");
      if (selector.includes("@role='combobox'")) return new MockLocator(this.scenario, "aria-root");
      if (selector === "option") return new MockLocator(this.scenario, "options");
    }
    if (this.key === "el-root") {
      if (selector.includes("selected-item")) return new MockLocator(this.scenario, "selected");
      return new MockLocator(this.scenario, "trigger");
    }
    if (this.key === "ant-root") {
      if (selector.includes("selection-item")) return new MockLocator(this.scenario, "selected");
      return new MockLocator(this.scenario, "trigger");
    }
    return new MockLocator(this.scenario, "missing");
  }

  async count(): Promise<number> {
    if (this.key === "el-root") return this.scenario.framework === "element-plus" ? 1 : 0;
    if (this.key === "ant-root") return this.scenario.framework === "ant-design" ? 1 : 0;
    if (this.key === "aria-root") return this.scenario.framework === "aria" ? 1 : 0;
    if (this.key === "missing") return 0;
    if (this.key === "options") return this.scenario.options.length;
    if (this.key === "selected") return this.scenario.selectedText ? 1 : 0;
    return 1;
  }

  first(): MockLocator {
    return this;
  }

  async click(): Promise<void> {
    if (this.key === "option") {
      this.scenario.clickedIndex = this.index;
      this.scenario.selectedText = this.scenario.options[this.index] ?? "";
    }
  }

  async waitFor(): Promise<void> {}

  async allTextContents(): Promise<string[]> {
    return this.key === "options" ? this.scenario.options : [];
  }

  nth(index: number): MockLocator {
    return new MockLocator(this.scenario, "option", index);
  }

  async evaluate(): Promise<string> {
    this.scenario.evaluateCalls++;
    if (this.scenario.framework === "native") {
      return this.scenario.evaluateCalls === 1 ? "select" : this.scenario.selectedText;
    }
    return "input";
  }

  async selectOption(option: { index: number }): Promise<void> {
    this.scenario.selectedText = this.scenario.options[option.index] ?? "";
    this.scenario.clickedIndex = option.index;
  }

  async getAttribute(name: string): Promise<string | null> {
    if (name === "role" && this.scenario.framework === "aria") {
      return "combobox";
    }
    if (name === "aria-valuetext" && this.scenario.framework === "aria") {
      return this.scenario.selectedText;
    }
    return null;
  }

  async textContent(): Promise<string> {
    return this.scenario.selectedText;
  }
}

class MockPage {
  constructor(private readonly scenario: Scenario) {}

  locator(selector: string): MockLocator {
    if (selector.includes("aria-selected")) return new MockLocator(this.scenario, "selected");
    if (selector.includes("__item") || selector.includes("item-option") || selector.includes('role="option"')) {
      return new MockLocator(this.scenario, "options");
    }
    return new MockLocator(this.scenario, "popup");
  }

  async waitForTimeout(): Promise<void> {}
}

function makeScenario(
  framework: Framework,
  options: string[] = ["本科", "硕士研究生", "博士"],
  selectedText = "",
): { scenario: Scenario; page: Page; locator: Locator } {
  const scenario: Scenario = {
    framework,
    options,
    selectedText,
    clickedIndex: null,
    evaluateCalls: 0,
  };
  return {
    scenario,
    page: new MockPage(scenario) as unknown as Page,
    locator: new MockLocator(scenario, "target") as unknown as Locator,
  };
}

async function testElementPlusSuccess(): Promise<void> {
  const mock = makeScenario("element-plus");
  const result = await dropdownHandler.fill(mock.page, mock.locator, "硕士");
  strictEqual(result.success, true);
  strictEqual(result.strategy, "element-plus");
  strictEqual(mock.scenario.clickedIndex, 1);
}

async function testAntDesignSuccess(): Promise<void> {
  const mock = makeScenario("ant-design", ["本科", "硕士", "博士"]);
  const result = await dropdownHandler.fill(mock.page, mock.locator, "硕士");
  strictEqual(result.success, true);
  strictEqual(result.strategy, "ant-design");
  strictEqual(mock.scenario.clickedIndex, 1);
}

async function testNativeSelectSuccess(): Promise<void> {
  const mock = makeScenario("native", ["本科", "硕士", "博士"]);
  const result = await dropdownHandler.fill(mock.page, mock.locator, "硕士");
  strictEqual(result.success, true);
  strictEqual(result.strategy, "native-select");
  strictEqual(mock.scenario.selectedText, "硕士");
}

async function testAriaSuccess(): Promise<void> {
  const mock = makeScenario("aria", ["本科", "硕士", "博士"]);
  const result = await dropdownHandler.fill(mock.page, mock.locator, "硕士");
  strictEqual(result.success, true);
  strictEqual(result.strategy, "aria");
}

async function testOptionNotFound(): Promise<void> {
  const mock = makeScenario("element-plus", ["本科", "博士"]);
  const result = await dropdownHandler.fill(mock.page, mock.locator, "硕士");
  strictEqual(result.success, false);
  strictEqual(result.reason, "option_not_found");
}

function testNormalizeAndContainsMatch(): void {
  strictEqual(normalizeText("  ＭＳ\n 硕 士  "), "MS硕士");
  strictEqual(optionTextMatches("硕士研究生", " 硕士\n"), true);
  strictEqual(optionTextMatches("本科", "硕士"), false);
}

async function testVerifierSuccess(): Promise<void> {
  const mock = makeScenario("element-plus", [], "硕士研究生");
  const result = await verifyDropdownValue(mock.page, mock.locator, "硕士");
  strictEqual(result.success, true);
  strictEqual(result.actualLength, 5);
  ok(result.reason.includes("matches"));
}

// 真实场景: 知识库 "硕士研究生"，页面 native select 选项为 "硕士"（field-4）
async function testReverseSubstringMatch(): Promise<void> {
  strictEqual(
    findMatchingOptionIndex(
      ["小学", "初中", "中技(中专/技校/职高)", "高中", "大专", "本科", "硕士", "博士", "博士后"],
      "硕士研究生",
    ),
    6,
  );
  strictEqual(findMatchingOptionIndex(["硕士", "博士"], "硕士研究生"), 0);
  strictEqual(optionTextMatches("硕士", "硕士研究生"), true);
}

async function testDegreeAliasMatch(): Promise<void> {
  strictEqual(findMatchingOptionIndex(["大专", "本科"], "专科"), 0);
  strictEqual(findMatchingOptionIndex(["本科", "硕士"], "学士"), 0);
  strictEqual(optionTextMatches("本科", "大学本科"), true);
  strictEqual(optionTextMatches("硕士", "研究生学历"), true);
}

async function testReverseVerifierSuccess(): Promise<void> {
  const mock = makeScenario("element-plus", [], "硕士");
  const result = await verifyDropdownValue(mock.page, mock.locator, "硕士研究生");
  strictEqual(result.success, true);
  ok(result.reason.includes("matches"));
}

async function testNoFalsePositive(): Promise<void> {
  strictEqual(findMatchingOptionIndex(["博士", "博士后"], "硕士研究生"), -1);
  strictEqual(optionTextMatches("高中", "硕士研究生"), false);
}

async function main(): Promise<void> {
  await testElementPlusSuccess();
  await testAntDesignSuccess();
  await testNativeSelectSuccess();
  await testAriaSuccess();
  await testOptionNotFound();
  testNormalizeAndContainsMatch();
  await testVerifierSuccess();
  await testReverseSubstringMatch();
  await testDegreeAliasMatch();
  await testReverseVerifierSuccess();
  await testNoFalsePositive();
  console.log("dropdown-handler: 11 passed, 0 failed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
