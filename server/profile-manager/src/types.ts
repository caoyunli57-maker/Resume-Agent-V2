export type Section = "basic" | "education" | "projects" | "skills";

export interface Basic {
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

export interface Education {
  school: string;
  major: string;
  major_category: string;
  subject_category: string;
  degree: string;
  start: string;
  end: string;
  [key: string]: unknown;
}

export interface Project {
  id: string;
  name: string;
  role: string;
  tech_stack: string[];
  description: string;
  keywords: string[];
  [key: string]: unknown;
}

export interface Skill {
  name: string;
  level: string;
  category: string;
  [key: string]: unknown;
}

export interface ProfileData {
  basic: Basic;
  education: { education: Education[] };
  projects: { projects: Project[] };
  skills: { skills: Skill[] };
}
