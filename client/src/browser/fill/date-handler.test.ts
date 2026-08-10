import { ok, strictEqual } from "node:assert";
import type { Locator, Page } from "playwright";
import { dateHandler } from "./date-handler.js";
import { normalizeDate } from "./date-normalizer.js";
import { verifyDateValue } from "./fill-verifier.js";

type Framework = "native-date" | "native-month" | "element-plus" | "ant-design";

interface Scenario {
  framework: Framework;
  actual: string;
  clicked: boolean;
}

class MockLocator {
  constructor(
    private readonly scenario: Scenario,
    private readonly key: string,
  ) {}

  locator(selector: string): MockLocator {
    if (this.key === "target") {
      if (selector === "input") return new MockLocator(this.scenario, "input");
      return new MockLocator(this.scenario, "missing");
    }
    if (this.key === "popup") {
      if (selector.includes("header-view") || selector.includes("date-picker__header")) {
        return new MockLocator(this.scenario, "header");
      }
      if (selector.includes('td[title="2020-09-01"]')) {
        return new MockLocator(this.scenario, "cell");
      }
      if (selector.includes("el-date-table")) return new MockLocator(this.scenario, "cell-list");
      if (selector.includes("el-month-table")) return new MockLocator(this.scenario, "month-list");
      if (selector.includes("picker-ok")) return new MockLocator(this.scenario, "missing");
      return new MockLocator(this.scenario, "nav");
    }
    return new MockLocator(this.scenario, "missing");
  }

  async count(): Promise<number> {
    if (this.key === "missing") return 0;
    if (this.key === "input") {
      return this.scenario.framework === "element-plus" ||
        this.scenario.framework === "ant-design" ? 1 : 0;
    }
    return 1;
  }

  first(): MockLocator { return this; }
  last(): MockLocator { return this; }
  async waitFor(): Promise<void> {}

  async getAttribute(name: string): Promise<string | null> {
    if (name !== "class" || this.key !== "target") return null;
    if (this.scenario.framework === "element-plus") return "el-date-editor";
    if (this.scenario.framework === "ant-design") return "ant-picker";
    return "";
  }

  async evaluate(fn?: unknown): Promise<string> {
    const source = String(fn ?? "");
    if (source.includes("element.type")) {
      if (this.scenario.framework === "native-date") return "date";
      if (this.scenario.framework === "native-month") return "month";
      return "";
    }
    return this.scenario.actual;
  }

  async fill(value: string): Promise<void> { this.scenario.actual = value; }
  async inputValue(): Promise<string> { return this.scenario.actual; }

  async click(): Promise<void> {
    if (this.key === "cell" || this.key === "cell-list" || this.key === "month-list") {
      this.scenario.clicked = true;
      this.scenario.actual = this.key === "month-list" ? "2020-09" : "2020-09-01";
    }
  }

  async textContent(): Promise<string> {
    if (this.key === "header" || this.key === "popup") return "2020年9月";
    return this.scenario.actual;
  }

  async allTextContents(): Promise<string[]> {
    if (this.key === "cell-list") return ["1"];
    if (this.key === "month-list") return ["9月"];
    return [];
  }

  nth(): MockLocator { return this; }
}

class MockPage {
  constructor(private readonly scenario: Scenario) {}
  locator(): MockLocator { return new MockLocator(this.scenario, "popup"); }
  async waitForTimeout(): Promise<void> {}
}

function mocks(framework: Framework, actual = "") {
  const scenario: Scenario = { framework, actual, clicked: false };
  return {
    scenario,
    page: new MockPage(scenario) as unknown as Page,
    locator: new MockLocator(scenario, "target") as unknown as Locator,
  };
}

async function main(): Promise<void> {
  {
    const mock = mocks("native-date");
    const result = await dateHandler.fill(mock.page, mock.locator, "2020/09/01", "date_picker");
    strictEqual(result.success, true);
    strictEqual(result.strategy, "native-date");
    strictEqual(mock.scenario.actual, "2020-09-01");
  }
  {
    const mock = mocks("element-plus");
    const result = await dateHandler.fill(mock.page, mock.locator, "2020年9月1日", "date_picker");
    strictEqual(result.success, true);
    strictEqual(result.strategy, "element-plus");
    strictEqual(mock.scenario.clicked, true);
  }
  {
    const mock = mocks("ant-design");
    const result = await dateHandler.fill(mock.page, mock.locator, "2020-09-01", "date_picker");
    strictEqual(result.success, true);
    strictEqual(result.strategy, "ant-design");
    strictEqual(mock.scenario.clicked, true);
  }
  {
    const mock = mocks("native-month");
    const result = await dateHandler.fill(mock.page, mock.locator, "2020年9月", "month_picker");
    strictEqual(result.success, true);
    strictEqual(result.strategy, "native-month");
    strictEqual(mock.scenario.actual, "2020-09");
  }

  strictEqual(normalizeDate("2020/09/01", "date_picker").value, "2020-09-01");
  strictEqual(normalizeDate("2020年9月", "month_picker").value, "2020-09");
  strictEqual(normalizeDate("２０２０－９－１", "date_picker").value, "2020-09-01");

  // 知识库常用 "2024.09"（年月，无日）
  strictEqual(normalizeDate("2020.09", "date_picker").value, "2020-09-01");
  strictEqual(normalizeDate("2020.09", "month_picker").value, "2020-09");
  strictEqual(normalizeDate("2020年9月", "date_picker").value, "2020-09-01");
  {
    const mock = mocks("native-date");
    const result = await dateHandler.fill(mock.page, mock.locator, "2020.09", "date_picker");
    strictEqual(result.success, true);
    strictEqual(mock.scenario.actual, "2020-09-01");
  }

  const invalid = normalizeDate("2020-02-30", "date_picker");
  strictEqual(invalid.success, false);
  strictEqual(invalid.reason, "unsupported_date_format");
  const handlerInvalid = await dateHandler.fill(
    mocks("native-date").page,
    mocks("native-date").locator,
    "September 2020",
    "date_picker",
  );
  strictEqual(handlerInvalid.reason, "unsupported_date_format");

  {
    const mock = mocks("native-date", "2020-09-02");
    const verification = await verifyDateValue(
      mock.page,
      mock.locator,
      "2020-09-01",
      "date_picker",
    );
    strictEqual(verification.success, false);
    strictEqual(verification.actualLength, 10);
    ok(!("actual" in verification));
  }

  console.log("date-handler: 7 passed, 0 failed");
}

main();
