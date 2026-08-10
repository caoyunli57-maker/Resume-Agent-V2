import { strictEqual } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import type { Locator, Page } from "playwright";
import { fileUploadHandler } from "./file-upload-handler.js";
import { verifyFileUpload } from "./fill-verifier.js";

type Mode = "native" | "hidden" | "associated" | "missing";

interface Scenario {
  mode: Mode;
  selectedName: string;
  evaluateCalls: number;
}

class MockLocator {
  constructor(private readonly scenario: Scenario, private readonly key = "target") {}

  locator(selector: string): MockLocator {
    if (selector.includes('input[type="file"]') || selector.includes("input[@type='file']")) {
      return new MockLocator(this.scenario, "file-input");
    }
    return new MockLocator(this.scenario, "missing");
  }

  first(): MockLocator { return this; }
  filter(): MockLocator { return this; }

  async count(): Promise<number> {
    if (this.key === "file-input") return this.scenario.mode === "associated" ? 1 : 0;
    if (this.key === "missing") return 0;
    return 1;
  }

  async evaluate(callback: (...args: never[]) => unknown): Promise<boolean | { count: number; firstName: string }> {
    this.scenario.evaluateCalls++;
    if (callback.toString().includes("input.files")) {
      return { count: 1, firstName: this.scenario.selectedName };
    }
    return this.key === "file-input" || this.scenario.mode === "native" || this.scenario.mode === "hidden";
  }

  async isVisible(): Promise<boolean> { return this.scenario.mode !== "hidden"; }

  async setInputFiles(filePath: string): Promise<void> {
    this.scenario.selectedName = basename(filePath);
  }

  async getAttribute(): Promise<string | null> { return null; }
}

class MockPage {
  locator(): MockLocator { return new MockLocator(this.scenario, "missing"); }
  constructor(private readonly scenario: Scenario) {}
  async waitForTimeout(): Promise<void> {}
}

function mock(mode: Mode): { scenario: Scenario; page: Page; locator: Locator } {
  const scenario: Scenario = { mode, selectedName: "", evaluateCalls: 0 };
  return {
    scenario,
    page: new MockPage(scenario) as unknown as Page,
    locator: new MockLocator(scenario) as unknown as Locator,
  };
}

async function main(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "resume-agent-upload-"));
  const pdf = join(directory, "fixture.pdf");
  writeFileSync(pdf, "%PDF-1.4 test", "utf8");
  try {
    const native = mock("native");
    const nativeResult = await fileUploadHandler.fill(native.page, native.locator, pdf, "resume.file");
    strictEqual(nativeResult.success, true);
    strictEqual(nativeResult.strategy, "native-file-input");

    const hidden = mock("hidden");
    const hiddenResult = await fileUploadHandler.fill(hidden.page, hidden.locator, pdf, "resume.file");
    strictEqual(hiddenResult.success, true);
    strictEqual(hiddenResult.strategy, "hidden-file-input");

    const associated = mock("associated");
    const associatedResult = await fileUploadHandler.fill(
      associated.page,
      associated.locator,
      pdf,
      "attachment.file",
    );
    strictEqual(associatedResult.success, true);
    strictEqual(associatedResult.strategy, "associated-file-input");

    const missing = mock("native");
    strictEqual(
      (await fileUploadHandler.fill(missing.page, missing.locator, join(directory, "absent.pdf"), "resume.file")).reason,
      "file_not_found",
    );

    native.scenario.selectedName = "different.pdf";
    const failedVerification = await verifyFileUpload(native.page, native.locator, pdf, 0);
    strictEqual(failedVerification.success, false);
    strictEqual(failedVerification.fileCount, 1);
    console.log("file-upload-handler: 5 passed, 0 failed");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
