import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { BasicProfile, ServerHealth } from "./types.js";

const PROFILE_SECTIONS = [
  "basic", "education", "projects", "experience",
  "skills", "certificates", "research", "preferences",
] as const;

function readEnvironment(clientPath: string): Record<string, string> {
  const path = join(clientPath, ".env");
  if (!existsSync(path)) return {};
  const values: Record<string, string> = {};
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function environmentPath(clientPath: string): string {
  return join(clientPath, ".env");
}

export function profileDirectory(clientPath: string): string {
  const configured = readEnvironment(clientPath).RESUME_AGENT_PROFILE_DIR;
  if (!configured) return resolve(clientPath, "..", "server", "knowledge", "examples", "profile");
  return isAbsolute(configured) ? configured : resolve(clientPath, configured);
}

function loadSection<T>(clientPath: string, section: typeof PROFILE_SECTIONS[number]): T {
  const path = join(profileDirectory(clientPath), `${section}.json`);
  if (!existsSync(path)) throw new Error(`本地资料不存在：${path}`);
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    throw new Error(`本地资料格式错误：${path}（${(error as Error).message}）`);
  }
}

function saveSection(clientPath: string, section: typeof PROFILE_SECTIONS[number], payload: unknown): void {
  const path = join(profileDirectory(clientPath), `${section}.json`);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  renameSync(temporary, path);
}

export function checkV2Health(clientPath: string): ServerHealth {
  const startedAt = Date.now();
  const env = readEnvironment(clientPath);
  const directory = profileDirectory(clientPath);
  const sectionCount = PROFILE_SECTIONS.filter((section) => existsSync(join(directory, `${section}.json`))).length;
  const provider = env.RESUME_AGENT_LLM_PROVIDER || "deepseek";
  const keyReady = provider !== "deepseek" || Boolean(env.DEEPSEEK_API_KEY && !/replace_with|你的/i.test(env.DEEPSEEK_API_KEY));
  const clientReady = existsSync(join(clientPath, "src", "main.ts")) && existsSync(join(clientPath, "node_modules", "tsx", "dist", "cli.mjs"));
  const ready = clientReady && keyReady && sectionCount === PROFILE_SECTIONS.length;
  const problems = [
    !clientReady ? "Client 或依赖未就绪" : "",
    !keyReady ? "DeepSeek API Key 未配置" : "",
    sectionCount !== PROFILE_SECTIONS.length ? `个人资料 ${sectionCount}/${PROFILE_SECTIONS.length}` : "",
  ].filter(Boolean);
  return {
    ready,
    status: ready ? "ready" : "configuration-error",
    model: provider === "deepseek" ? env.DEEPSEEK_MODEL || "deepseek-v4-flash" : "Legacy Server",
    version: "RM-V2",
    latencyMs: Date.now() - startedAt,
    error: problems.length ? problems.join("；") : undefined,
  };
}

export function profileCompletion(clientPath: string): { percent: number; sections: Record<string, boolean> } {
  const basic = loadSection<Record<string, unknown>>(clientPath, "basic");
  const education = loadSection<Record<string, unknown>>(clientPath, "education");
  const projects = loadSection<Record<string, unknown>>(clientPath, "projects");
  const skills = loadSection<Record<string, unknown>>(clientPath, "skills");
  const sections = {
    basic: Boolean(basic.name && basic.phone && basic.email),
    education: Array.isArray(education.education) && education.education.length > 0,
    projects: Array.isArray(projects.projects) && projects.projects.length > 0,
    skills: Array.isArray(skills.skills) && skills.skills.length > 0,
  };
  return {
    percent: Math.round(Object.values(sections).filter(Boolean).length / Object.keys(sections).length * 100),
    sections,
  };
}

export const loadBasicProfile = (clientPath: string): BasicProfile => loadSection(clientPath, "basic");
export const saveBasicProfile = (clientPath: string, profile: BasicProfile) => {
  saveSection(clientPath, "basic", profile);
  return { saved: true, reloaded: true };
};
export const loadEducationProfile = (clientPath: string): { education: unknown[] } => {
  const payload = loadSection<{ education?: unknown[] }>(clientPath, "education");
  return { education: Array.isArray(payload.education) ? payload.education : [] };
};
export const saveEducationProfile = (clientPath: string, profile: { education: unknown[] }) => {
  saveSection(clientPath, "education", profile);
  return { saved: true, reloaded: true };
};
export const loadProjectsProfile = (clientPath: string): { projects: unknown[] } => {
  const payload = loadSection<{ projects?: unknown[] }>(clientPath, "projects");
  return { projects: Array.isArray(payload.projects) ? payload.projects : [] };
};
export const saveProjectsProfile = (clientPath: string, profile: { projects: unknown[] }) => {
  saveSection(clientPath, "projects", profile);
  return { saved: true, reloaded: true };
};
export const loadExperienceProfile = (clientPath: string): { experience: unknown[] } => {
  const payload = loadSection<{ experience?: unknown[] }>(clientPath, "experience");
  return { experience: Array.isArray(payload.experience) ? payload.experience : [] };
};
export const saveExperienceProfile = (clientPath: string, profile: { experience: unknown[] }) => {
  saveSection(clientPath, "experience", profile);
  return { saved: true, reloaded: true };
};
