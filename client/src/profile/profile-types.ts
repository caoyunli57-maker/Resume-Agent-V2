export const PROFILE_SECTIONS = [
  "basic",
  "education",
  "projects",
  "experience",
  "skills",
  "certificates",
  "research",
  "preferences",
] as const;

export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

export interface BasicProfile {
  name: string;
  phone: string;
  email: string;
  github: string;
  blog: string;
  location: string;
  [key: string]: unknown;
}

export interface EducationEntry {
  school: string;
  major: string;
  degree: string;
  start: string;
  end: string;
  [key: string]: unknown;
}

export interface ProjectEntry {
  id: string;
  name: string;
  role: string;
  tech_stack: string[];
  description: string;
  keywords: string[];
  [key: string]: unknown;
}

export interface SkillEntry {
  name: string;
  level: string;
  category: string;
  [key: string]: unknown;
}

export interface ProfileSectionDataMap {
  basic: BasicProfile;
  education: { education: EducationEntry[] };
  projects: { projects: ProjectEntry[] };
  experience: { experience: Array<Record<string, unknown>> };
  skills: { skills: SkillEntry[] };
  certificates: {
    certificates: Array<Record<string, unknown>>;
    awards: Array<Record<string, unknown>>;
  };
  research: {
    papers: Array<Record<string, unknown>>;
    research: Array<Record<string, unknown>>;
    patents: Array<Record<string, unknown>>;
  };
  preferences: Record<string, unknown>;
}

export interface ProfileValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ProfileSaveResult {
  saved: boolean;
  section: ProfileSection;
  backupCreated: boolean;
  reloaded: boolean;
}

export type ProfileSchema = Record<string, unknown> & {
  sectionSchemas?: Record<string, unknown>;
};
