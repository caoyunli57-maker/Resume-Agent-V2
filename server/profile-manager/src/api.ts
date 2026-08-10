import type { ProfileData, Section } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: unknown } | null;
    const detail = payload?.detail;
    if (typeof detail === "object" && detail && "errors" in detail) {
      const errors = (detail as { errors?: string[] }).errors;
      throw new Error(errors?.join("；") || "资料校验失败");
    }
    throw new Error(`保存失败（HTTP ${response.status}）`);
  }
  return response.json() as Promise<T>;
}

export function loadSection<S extends Section>(section: S): Promise<ProfileData[S]> {
  return request<ProfileData[S]>(`/profile/${section}`);
}

export function saveSection<S extends Section>(
  section: S,
  data: ProfileData[S],
): Promise<{ saved: boolean; reloaded: boolean }> {
  return request(`/profile/${section}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });
}
