import { normalizeServerUrl } from "./server-health.js";
import type { BasicProfile } from "./types.js";

export function profilePageUrl(serverUrl: string): string {
  return `${normalizeServerUrl(serverUrl)}/profile`;
}

export async function checkProfilePage(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(profilePageUrl(serverUrl), {
      signal: AbortSignal.timeout(5_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function profileCompletion(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ percent: number; sections: Record<string, boolean> }> {
  const base = normalizeServerUrl(serverUrl);
  const names = ["basic", "education", "projects", "skills"] as const;
  const responses = await Promise.all(
    names.map((name) => fetchImpl(`${base}/profile/${name}`, { signal: AbortSignal.timeout(5_000) })),
  );
  if (responses.some((response) => !response.ok)) throw new Error("Profile API unavailable");
  const [basic, education, projects, skills] = await Promise.all(
    responses.map((response) => response.json() as Promise<Record<string, unknown>>),
  );
  const sections = {
    basic: Boolean(basic.name && basic.phone && basic.email),
    education: Array.isArray(education.education) && education.education.length > 0,
    projects: Array.isArray(projects.projects) && projects.projects.length > 0,
    skills: Array.isArray(skills.skills) && skills.skills.length > 0,
  };
  return {
    percent: Math.round((Object.values(sections).filter(Boolean).length / names.length) * 100),
    sections,
  };
}

export async function loadBasicProfile(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<BasicProfile> {
  const response = await fetchImpl(`${normalizeServerUrl(serverUrl)}/profile/basic`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`基础资料加载失败（HTTP ${response.status}）`);
  return response.json() as Promise<BasicProfile>;
}

export async function saveBasicProfile(
  serverUrl: string,
  profile: BasicProfile,
  fetchImpl: typeof fetch = fetch,
): Promise<{ saved: boolean; reloaded: boolean }> {
  const response = await fetchImpl(`${normalizeServerUrl(serverUrl)}/profile/basic`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`基础资料保存失败（HTTP ${response.status}）${detail ? `：${detail}` : ""}`);
  }
  return response.json() as Promise<{ saved: boolean; reloaded: boolean }>;
}

export async function loadEducationProfile(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ education: unknown[] }> {
  const response = await fetchImpl(`${normalizeServerUrl(serverUrl)}/profile/education`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`教育经历加载失败（HTTP ${response.status}）`);
  const payload = await response.json() as { education?: unknown[] };
  return { education: Array.isArray(payload.education) ? payload.education : [] };
}

export async function saveEducationProfile(
  serverUrl: string,
  profile: { education: unknown[] },
  fetchImpl: typeof fetch = fetch,
): Promise<{ saved: boolean; reloaded: boolean }> {
  const response = await fetchImpl(`${normalizeServerUrl(serverUrl)}/profile/education`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`教育经历保存失败（HTTP ${response.status}）${detail ? `：${detail}` : ""}`);
  }
  return response.json() as Promise<{ saved: boolean; reloaded: boolean }>;
}

export async function loadProjectsProfile(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ projects: unknown[] }> {
  const response = await fetchImpl(`${normalizeServerUrl(serverUrl)}/profile/projects`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`项目经历加载失败（HTTP ${response.status}）`);
  const payload = await response.json() as { projects?: unknown[] };
  return { projects: Array.isArray(payload.projects) ? payload.projects : [] };
}

export async function saveProjectsProfile(
  serverUrl: string,
  profile: { projects: unknown[] },
  fetchImpl: typeof fetch = fetch,
): Promise<{ saved: boolean; reloaded: boolean }> {
  const response = await fetchImpl(`${normalizeServerUrl(serverUrl)}/profile/projects`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`项目经历保存失败（HTTP ${response.status}）${detail ? `：${detail}` : ""}`);
  }
  return response.json() as Promise<{ saved: boolean; reloaded: boolean }>;
}
