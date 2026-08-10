import { config } from "../config/config.js";
import type {
  ProfileSaveResult,
  ProfileSchema,
  ProfileSection,
  ProfileSectionDataMap,
  ProfileValidationResult,
} from "./profile-types.js";

export type ProfileFetch = typeof fetch;

export class ProfileClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl = config.server.baseUrl,
    private readonly fetchImpl: ProfileFetch = globalThis.fetch,
    private readonly timeoutMs = 15_000,
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  getSchema(): Promise<ProfileSchema> {
    return this.request<ProfileSchema>("/profile/schema");
  }

  getSection<S extends ProfileSection>(section: S): Promise<ProfileSectionDataMap[S]> {
    return this.request<ProfileSectionDataMap[S]>(`/profile/${encodeURIComponent(section)}`);
  }

  updateSection<S extends ProfileSection>(
    section: S,
    data: ProfileSectionDataMap[S],
  ): Promise<ProfileSaveResult> {
    return this.request<ProfileSaveResult>(`/profile/${encodeURIComponent(section)}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  }

  validate<S extends ProfileSection>(
    section: S,
    data: ProfileSectionDataMap[S],
  ): Promise<ProfileValidationResult> {
    return this.request<ProfileValidationResult>("/profile/validate", {
      method: "POST",
      body: JSON.stringify({ section, data }),
    });
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json", ...init.headers },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Profile API request failed with HTTP ${response.status}`);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timeout);
    }
  }
}
