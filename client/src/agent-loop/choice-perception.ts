import type { Page } from "playwright";
import type { FillPlanEntry } from "../api/server-client.js";
import type { LocatorInfo } from "../browser/page-parser.js";
import { resolveLocator } from "../browser/fill/locator-resolver.js";
import { probeComboboxOptions } from "../browser/fill/combobox-handler.js";
import type { ChoicePerception, PerceivedOption } from "./types.js";

const CHOICE_HINTS = new Set(["select", "combobox", "dropdown"]);

function optionId(index: number): string {
  return `option-${index}`;
}

function labelOf(entry: FillPlanEntry): string {
  return entry.fieldLabel.trim() || "未命名选项字段";
}

function optionsFromTexts(texts: string[]): PerceivedOption[] {
  const seen = new Set<string>();
  return texts.flatMap((rawText) => {
    const text = rawText.trim();
    if (!text || seen.has(text)) return [];
    seen.add(text);
    return [{ optionId: optionId(seen.size - 1), text, value: null, hasChildren: false }];
  });
}

/**
 * Perception phase: read current page choices without sending browser locators
 * or performing a selection. Dynamic controls are closed immediately after
 * their options have been observed.
 */
export async function perceiveChoiceOptions(
  page: Page,
  entries: FillPlanEntry[],
  locatorMap: Record<string, LocatorInfo>,
): Promise<ChoicePerception[]> {
  const unique = new Map<string, FillPlanEntry>();
  for (const entry of entries) {
    if (CHOICE_HINTS.has(entry.controlHint) && !unique.has(entry.elementId)) {
      unique.set(entry.elementId, entry);
    }
  }

  const perceptions: ChoicePerception[] = [];
  for (const entry of unique.values()) {
    const info = locatorMap[entry.elementId];
    if (!info) {
      perceptions.push({
        elementId: entry.elementId,
        fieldLabel: labelOf(entry),
        interactionKind: "option_list",
        options: [],
        status: "probe_failed",
        reason: "locator_not_found",
      });
      continue;
    }

    const resolved = await resolveLocator(page, info);
    if (!resolved.found || !resolved.locator) {
      perceptions.push({
        elementId: entry.elementId,
        fieldLabel: labelOf(entry),
        interactionKind: "option_list",
        options: [],
        status: "probe_failed",
        reason: "locator_not_found",
      });
      continue;
    }

    const locator = resolved.locator as ReturnType<Page["locator"]>;
    const tagName = await locator.evaluate((element) => element.tagName.toLowerCase()).catch(() => "");
    if (tagName === "select") {
      const options = locator.locator("option");
      const texts = await options.allTextContents();
      const count = await options.count();
      const observed: PerceivedOption[] = [];
      for (let index = 0; index < count; index++) {
        const text = texts[index]?.trim() ?? "";
        if (!text) continue;
        observed.push({
          optionId: optionId(index),
          text,
          value: await options.nth(index).getAttribute("value"),
          hasChildren: false,
        });
      }
      perceptions.push({
        elementId: entry.elementId,
        fieldLabel: labelOf(entry),
        interactionKind: "option_list",
        options: observed,
        status: observed.length ? "ready" : "empty",
        ...(observed.length ? {} : { reason: "empty_options" }),
      });
      continue;
    }

    const probe = await probeComboboxOptions(page, locator);
    const options = optionsFromTexts(probe.texts);
    perceptions.push({
      elementId: entry.elementId,
      fieldLabel: labelOf(entry),
      interactionKind: "option_list",
      options,
      status: probe.success && options.length ? "ready" : probe.reason === "combobox_not_found" ? "unsupported" : "probe_failed",
      ...(!probe.success ? { reason: probe.reason ?? "probe_failed" } : {}),
    });
  }
  return perceptions;
}
