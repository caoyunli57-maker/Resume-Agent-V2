import type { Locator } from "playwright";

export const radioHandler = {
  async fill(locator: Locator): Promise<{ success: boolean; reason?: string }> {
    try {
      if (await locator.isChecked().catch(() => false)) return { success: true };
      await locator.check({ force: true });
      return await locator.isChecked()
        ? { success: true }
        : { success: false, reason: "radio did not become checked" };
    } catch (error) {
      try {
        // Component libraries often render the native input at 0×0 beneath a
        // visible styled label. Native click() still follows radio semantics
        // and dispatches the framework's change handlers.
        await locator.evaluate((element) => (element as HTMLInputElement).click());
        return await locator.isChecked()
          ? { success: true }
          : { success: false, reason: "radio click was not retained" };
      } catch {
        return { success: false, reason: error instanceof Error ? error.message : "radio selection failed" };
      }
    }
  },
};
