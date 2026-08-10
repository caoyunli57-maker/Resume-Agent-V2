/**
 * Shared contracts for the perception → thinking → decision → execution loop.
 * These contracts intentionally contain no CSS/XPath/browser locator data.
 */

export type InteractionKind =
  | "text"
  | "option_list"
  | "option_path"
  | "date"
  | "file"
  | "unsupported";

export interface PerceivedOption {
  /** Stable only within this one perception pass. */
  optionId: string;
  text: string;
  value: string | null;
  hasChildren: boolean;
}

export interface ChoicePerception {
  elementId: string;
  fieldLabel: string;
  interactionKind: "option_list" | "option_path";
  options: PerceivedOption[];
  status: "ready" | "empty" | "unsupported" | "probe_failed";
  reason?: string;
}

export interface ChoiceDecision {
  elementId: string;
  action: "select_option" | "skip";
  optionId?: string;
  confidence: number;
  reason?: string;
}

export interface AppliedChoiceDecision {
  optionId: string;
  optionText: string;
  confidence: number;
  source: "model" | "local-fallback";
}
