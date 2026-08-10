import type { FillPlanEntry } from "../api/server-client.js";
import { config } from "../config/config.js";
import { findComboboxOptionIndex } from "../browser/fill/combobox-handler.js";
import type {
  AppliedChoiceDecision,
  ChoiceDecision,
  ChoicePerception,
} from "./types.js";

interface DecisionApiItem {
  elementId: string;
  action: "select_option" | "skip";
  optionId?: string;
  confidence: number;
  reason?: string;
}

export interface ChoiceDecisionRun {
  entries: FillPlanEntry[];
  source: "model" | "local-fallback" | "none";
  selectedCount: number;
  unresolvedCount: number;
}

function isChoiceEntry(entry: FillPlanEntry): boolean {
  return ["select", "combobox", "dropdown"].includes(entry.controlHint);
}

function localFallback(entry: FillPlanEntry, perception: ChoicePerception): ChoiceDecision {
  const index = findComboboxOptionIndex(
    perception.options.map((option) => option.text),
    entry.suggestedValue,
  );
  if (index < 0) {
    return {
      elementId: entry.elementId,
      action: "skip",
      confidence: 0,
      reason: "no_local_option_match",
    };
  }
  return {
    elementId: entry.elementId,
    action: "select_option",
    optionId: perception.options[index].optionId,
    confidence: 0.75,
    reason: "local_option_similarity",
  };
}

async function requestModelDecisions(
  entries: FillPlanEntry[],
  perceptions: Map<string, ChoicePerception>,
): Promise<ChoiceDecision[] | null> {
  const payload = entries.flatMap((entry) => {
    const perception = perceptions.get(entry.elementId);
    if (!perception || perception.status !== "ready" || perception.options.length === 0) return [];
    return [{
      elementId: entry.elementId,
      field: entry.fieldLabel,
      field_type: entry.fieldType,
      ...(entry.instanceIndex === undefined ? {} : { instanceIndex: entry.instanceIndex }),
      interactionKind: perception.interactionKind,
      options: perception.options,
    }];
  });
  if (!payload.length) return [];

  // V2 keeps actual profile values local. Option selection uses the
  // deterministic similarity matcher below, so DeepSeek never needs to see
  // values such as gender, education level or place of origin.
  if (config.ai.provider === "deepseek") return null;

  try {
    const response = await fetch(`${config.server.baseUrl}/decide-choice-options`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.server.timeout),
    });
    if (!response.ok) return null;
    const raw: unknown = await response.json();
    if (!Array.isArray(raw)) return null;
    const expected = new Set(payload.map((item) => item.elementId));
    return raw.flatMap((item): ChoiceDecision[] => {
      if (!item || typeof item !== "object") return [];
      const candidate = item as Partial<DecisionApiItem>;
      if (typeof candidate.elementId !== "string" || !expected.has(candidate.elementId)) return [];
      if (candidate.action !== "select_option" && candidate.action !== "skip") return [];
      return [{
        elementId: candidate.elementId,
        action: candidate.action,
        ...(typeof candidate.optionId === "string" ? { optionId: candidate.optionId } : {}),
        confidence: typeof candidate.confidence === "number" ? candidate.confidence : 0,
        ...(typeof candidate.reason === "string" ? { reason: candidate.reason } : {}),
      }];
    });
  } catch {
    return null;
  }
}

/**
 * Resolve one currently visible menu level during confirmed execution. The
 * semantic value stays local; the server can only return one observed option.
 */
export async function decideChoiceForObservedOptions(
  entry: FillPlanEntry,
  optionTexts: string[],
): Promise<{ optionText: string; source: "model" | "local-fallback" } | null> {
  const options = optionTexts
    .map((raw, index) => ({ optionId: `option-${index}`, text: raw.trim(), value: null, hasChildren: false }))
    .filter((option) => Boolean(option.text));
  if (!options.length) return null;
  const perception: ChoicePerception = {
    elementId: entry.elementId,
    fieldLabel: entry.fieldLabel,
    interactionKind: "option_list",
    options,
    status: "ready",
  };
  const perceptions = new Map([[entry.elementId, perception]]);
  const modelDecisions = await requestModelDecisions([entry], perceptions);
  const decision = modelDecisions?.find((item) => item.elementId === entry.elementId);
  if (decision?.action === "select_option") {
    const selected = options.find((option) => option.optionId === decision.optionId);
    if (selected) return { optionText: selected.text, source: "model" };
  }
  const fallback = localFallback(entry, perception);
  if (fallback.action !== "select_option") return null;
  const selected = options.find((option) => option.optionId === fallback.optionId);
  return selected ? { optionText: selected.text, source: "local-fallback" } : null;
}

/** Decision phase. The model can only choose a previously perceived optionId. */
export async function decideAndApplyChoices(
  entries: FillPlanEntry[],
  perceptionsList: ChoicePerception[],
): Promise<ChoiceDecisionRun> {
  const perceptions = new Map(perceptionsList.map((item) => [item.elementId, item]));
  const seenChoiceIds = new Set<string>();
  const choiceEntries = entries.filter((entry) => {
    if (!isChoiceEntry(entry) || seenChoiceIds.has(entry.elementId)) return false;
    seenChoiceIds.add(entry.elementId);
    return true;
  });
  const modelDecisions = await requestModelDecisions(choiceEntries, perceptions);
  const source: ChoiceDecisionRun["source"] = modelDecisions === null
    ? "local-fallback"
    : modelDecisions.length ? "model" : "none";
  const decisions = new Map<string, ChoiceDecision>();
  if (modelDecisions === null) {
    for (const entry of choiceEntries) {
      const perception = perceptions.get(entry.elementId);
      if (perception?.status === "ready") decisions.set(entry.elementId, localFallback(entry, perception));
    }
  } else {
    for (const decision of modelDecisions) decisions.set(decision.elementId, decision);
  }

  let selectedCount = 0;
  let unresolvedCount = 0;
  const enriched = entries.map((entry) => {
    const perception = perceptions.get(entry.elementId);
    const decision = decisions.get(entry.elementId);
    if (!isChoiceEntry(entry) || !perception || !decision || decision.action !== "select_option") {
      if (isChoiceEntry(entry)) unresolvedCount++;
      return entry;
    }
    const option = perception.options.find((item) => item.optionId === decision.optionId);
    if (!option) {
      unresolvedCount++;
      return entry;
    }
    selectedCount++;
    const choice: AppliedChoiceDecision = {
      optionId: option.optionId,
      optionText: option.text,
      confidence: decision.confidence,
      source: source === "model" ? "model" : "local-fallback",
    };
    return { ...entry, choice };
  });
  return { entries: enriched, source, selectedCount, unresolvedCount };
}
