export interface DesktopConfig {
  serverUrl: string;
  clientPath: string;
  chromePath: string;
}

export interface ServerHealth {
  ready: boolean;
  status: string;
  version?: string;
  model?: string;
  latencyMs: number;
  error?: string;
}

export interface TokenCounts {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  requests: number;
}

export interface TokenUsageSnapshot {
  session: TokenCounts;
  cumulative: TokenCounts;
  lastRequest: {
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    httpMs: number;
    time: string;
  } | null;
}

export type ClientState = "stopped" | "starting" | "running" | "stopping" | "error";
export type WorkflowState = "ready" | "scanning" | "waiting-login" | "planning" | "perceiving" | "deciding" | "waiting-confirmation" | "filling" | "completed";

export interface BasicProfile {
  name: string;
  gender: string;
  birth_date: string;
  age: number | "";
  phone: string;
  phone_type: string;
  email: string;
  identity_document_type: string;
  identity_document_number: string;
  native_place: string;
  household_registration: string;
  location: string;
  nationality: string;
  ethnicity: string;
  political_status: string;
  marital_status: string;
  github: string;
  blog: string;
  first_degree?: string;
  highest_degree?: string;
  undergraduate_school?: string;
  [key: string]: unknown;
}

export interface FillSummary {
  timestamp?: string;
  page?: string;
  fieldCount: number;
  planCount: number;
  successCount: number;
  skipCount: number;
  verifySuccessCount: number;
  duration: number;
}

export interface ApplicationRecord {
  company: string;
  url: string;
  time: string;
  status: "draft" | "filling" | "completed" | "submitted";
  result: {
    planCount: number;
    executedCount: number;
    verifiedCount: number;
    failedCount: number;
    completedElementIds: string[];
    failedElementIds: string[];
  };
}
