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

export interface ComplianceDeclarations {
  has_relatives_or_close_contacts_at_employer: boolean | null;
  has_other_full_or_part_time_job: boolean | null;
  has_investment_or_profit_entity: boolean | null;
  has_relatives_or_close_contacts_at_competitor_or_customer: boolean | null;
  has_conflict_of_interest: boolean | null;
  confirmed_at?: string;
}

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
  graduation_date?: string;
  latest_graduate_school_type?: string;
  hobbies?: string;
  self_evaluation?: string;
  languages?: string;
  job_intention?: string;
  expected_monthly_salary?: string;
  expected_annual_salary?: string;
  declarations?: ComplianceDeclarations;
  [key: string]: unknown;
}

export interface EducationEntry {
  city: string;
  school: string;
  major_category: string;
  major: string;
  education_level: string;
  degree: string;
  study_mode: string;
  start: string;
  end: string;
}

export interface EducationProfile {
  education: EducationEntry[];
}

export interface ProjectEntry {
  id: string;
  name: string;
  role: string;
  start: string;
  end: string;
  description: string;
  tech_stack: string[];
  keywords: string[];
  achievements?: string;
  responsibilities?: string[];
  [key: string]: unknown;
}

export interface ProjectsProfile {
  projects: ProjectEntry[];
}

export interface ExperienceEntry {
  company: string;
  position: string;
  department: string;
  start: string;
  end: string;
  description: string;
}

export interface ExperienceProfile {
  experience: ExperienceEntry[];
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

export interface ClientLogEntry {
  stream: "stdout" | "stderr";
  text: string;
  time: string;
}

export interface ResumeAgentApi {
  getConfig(): Promise<DesktopConfig>;
  saveConfig(config: DesktopConfig): Promise<DesktopConfig>;
  selectClientPath(): Promise<string | null>;
  openEnvironmentFile(): Promise<string>;
  checkServer(): Promise<ServerHealth>;
  getProfileCompletion(): Promise<{ percent: number; sections: Record<string, boolean> }>;
  openProfile(): Promise<boolean>;
  getBasicProfile(): Promise<BasicProfile>;
  saveBasicProfile(profile: BasicProfile): Promise<{ saved: boolean; reloaded: boolean }>;
  getEducationProfile(): Promise<EducationProfile>;
  saveEducationProfile(profile: EducationProfile): Promise<{ saved: boolean; reloaded: boolean }>;
  getProjectsProfile(): Promise<ProjectsProfile>;
  saveProjectsProfile(profile: ProjectsProfile): Promise<{ saved: boolean; reloaded: boolean }>;
  getExperienceProfile(): Promise<ExperienceProfile>;
  saveExperienceProfile(profile: ExperienceProfile): Promise<{ saved: boolean; reloaded: boolean }>;
  startClient(): Promise<{ started: boolean; clientPath: string }>;
  sendClientCommand(command: string): Promise<boolean>;
  stopClient(): Promise<boolean>;
  getClientState(): Promise<ClientState>;
  getTokenUsage(): Promise<TokenUsageSnapshot>;
  getFillSummary(): Promise<FillSummary>;
  getApplications(): Promise<ApplicationRecord[]>;
  onClientLog(callback: (entry: ClientLogEntry) => void): () => void;
  onClientState(callback: (state: ClientState) => void): () => void;
  onWorkflowState(callback: (state: WorkflowState) => void): () => void;
  onTokenUsage(callback: (usage: TokenUsageSnapshot) => void): () => void;
}

declare global {
  interface Window {
    resumeAgent: ResumeAgentApi;
  }
}
