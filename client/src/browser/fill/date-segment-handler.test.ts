import { strictEqual } from "node:assert";
import type { Locator, Page } from "playwright";
import {
  dateSegmentHandler,
  detectDateSegmentPart,
  parseDateParts,
} from "./date-segment-handler.js";

interface Scenario {
  typed: string[];
  actual: string;
  getAttribute: string | null;
  events: string[];
  focusFails: boolean;
  forcedClickFails: boolean;
}

class MockLocator {
  constructor(
    private readonly scenario: Scenario,
    private readonly key: string,
  ) {}

  async scrollIntoViewIfNeeded(): Promise<void> {
    this.scenario.events.push("scroll");
  }
  async focus(): Promise<void> {
    this.scenario.events.push("focus");
    if (this.scenario.focusFails) throw new Error("focus blocked");
  }
  async click(options?: { force?: boolean }): Promise<void> {
    this.scenario.events.push(options?.force ? "force-click" : "click");
    if (options?.force && this.scenario.forcedClickFails) {
      throw new Error("forced click blocked");
    }
    this.scenario.actual = "";
  }
  async press(key: string): Promise<void> {
    if (key === "Tab" && this.scenario.actual.length === 0) this.scenario.actual = "";
  }
  async pressSequentially(value: string): Promise<void> {
    this.scenario.typed.push(value);
    this.scenario.actual = value;
  }
  async getAttribute(name: string): Promise<string | null> {
    if (name === "role") return "spinbutton";
    return this.scenario.getAttribute;
  }
  async evaluate(fn?: unknown): Promise<string> {
    const source = String(fn ?? "");
    if (source.includes("aria-valuetext")) {
      return this.scenario.getAttribute ?? this.scenario.actual;
    }
    return this.scenario.actual;
  }
}

class MockPage {
  async waitForTimeout(): Promise<void> {}
}

function mock(
  actual = "",
  options: Partial<Pick<Scenario, "focusFails" | "forcedClickFails">> = {},
): {
  scenario: Scenario;
  page: Page;
  locator: Locator;
} {
  const scenario: Scenario = {
    typed: [], actual, getAttribute: null, events: [],
    focusFails: false, forcedClickFails: false, ...options,
  };
  return {
    scenario,
    page: new MockPage() as unknown as Page,
    locator: new MockLocator(scenario, "target") as unknown as Locator,
  };
}

async function main(): Promise<void> {
  strictEqual(detectDateSegmentPart("年, 请选择开始时间"), "year");
  strictEqual(detectDateSegmentPart("月, 请选择开始时间"), "month");
  strictEqual(detectDateSegmentPart("日, 请选择开始时间"), "day");
  strictEqual(detectDateSegmentPart("请选择开始时间"), null);

  const parts = parseDateParts("2024.09");
  strictEqual(parts?.year, 2024);
  strictEqual(parts?.month, 9);
  strictEqual(parts?.day, null);
  strictEqual(parseDateParts("2024-08-15")?.day, 15);
  strictEqual(parseDateParts("2024年9月")?.month, 9);
  strictEqual(parseDateParts("hello"), null);

  // 年开始段：键入 "2024"
  {
    const item = mock();
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "2024.09", "year",
    );
    strictEqual(result.success, true);
    strictEqual(item.scenario.typed.join(","), "2024");
    strictEqual(item.scenario.events.includes("focus"), true);
    strictEqual(item.scenario.events.includes("click"), false);
    strictEqual(item.scenario.events.includes("force-click"), false);
    const verified = await dateSegmentHandler.verify(item.locator, "2024.09", "year");
    strictEqual(verified.success, true);
  }
  // 月段：键入 "9"
  {
    const item = mock();
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "2024.09", "month",
    );
    strictEqual(result.success, true);
    strictEqual(item.scenario.typed.join(","), "9");
  }
  // 日段：无日，缺省 "1"
  {
    const item = mock();
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "2024.09", "day",
    );
    strictEqual(result.success, true);
    strictEqual(item.scenario.typed.join(","), "1");
  }
  // 结束时间完整日期
  {
    const item = mock();
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "2025-06-30", "day",
    );
    strictEqual(result.success, true);
    strictEqual(item.scenario.typed.join(","), "30");
  }
  // 无法解析 → 失败
  {
    const item = mock();
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "不知道", "year",
    );
    strictEqual(result.success, false);
  }
  // 普通聚焦失败时，受限的强制点击作为兼容兜底。
  {
    const item = mock("", { focusFails: true });
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "2024.09", "year",
    );
    strictEqual(result.success, true);
    strictEqual(item.scenario.events.includes("force-click"), true);
  }
  // 聚焦与兜底点击均失败时快速返回，不让调用方等待默认的 30 秒。
  {
    const item = mock("", { focusFails: true, forcedClickFails: true });
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "2024.09", "year",
    );
    strictEqual(result.success, false);
    strictEqual(result.reason.includes("date_segment_focus_failed"), true);
  }
  // 验证不匹配（段里不是期望数字）
  {
    const item = mock();
    const result = await dateSegmentHandler.fill(
      item.page, item.locator, "2024.09", "year",
    );
    strictEqual(result.success, true);
    item.scenario.actual = "2025";
    const verified = await dateSegmentHandler.verify(item.locator, "2024.09", "year");
    strictEqual(verified.success, false);
  }

  console.log("date-segment-handler: 25 passed, 0 failed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
