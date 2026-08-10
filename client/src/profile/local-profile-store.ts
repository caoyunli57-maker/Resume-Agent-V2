import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "../config/config.js";
import { PROFILE_SECTIONS, type ProfileSection } from "./profile-types.js";

type JsonObject = Record<string, unknown>;

const KEY_ALIASES: Record<string, string> = {
  start_date: "start",
  end_date: "end",
  name: "name",
};

export class LocalProfileStore {
  constructor(private readonly directory = config.profile.directory) {}

  loadSection(section: ProfileSection): JsonObject {
    const path = join(this.directory, `${section}.json`);
    if (!existsSync(path)) return {};
    try {
      const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
      return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
    } catch (error) {
      throw new Error(`本地资料读取失败 ${path}: ${(error as Error).message}`);
    }
  }

  resolve(fieldType: string, instanceIndex = 0): string {
    const [namespace, rawKey] = fieldType.split(".", 2);
    if (!namespace || !rawKey) return "";
    const key = KEY_ALIASES[rawKey] ?? rawKey;

    if (namespace === "basic") return this.scalar(this.loadSection("basic")[key]);
    if (namespace === "education") return this.fromArray("education", "education", instanceIndex, key);
    if (namespace === "project") return this.fromArray("projects", "projects", instanceIndex, key);
    if (namespace === "experience") return this.fromArray("experience", "experience", instanceIndex, key);
    if (namespace === "preference" || namespace === "job") {
      return this.scalar(this.loadSection("preferences")[key]);
    }
    if (namespace === "declaration") {
      const declarations = this.loadSection("basic").declarations;
      if (!declarations || typeof declarations !== "object" || Array.isArray(declarations)) return "";
      return this.scalar((declarations as JsonObject)[key]);
    }
    if (namespace === "skill") {
      const section = this.loadSection("skills");
      const skills = Array.isArray(section.skills) ? section.skills : [];
      return skills.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return "";
        const record = item as JsonObject;
        return this.scalar(record.name ?? record.content);
      }).filter(Boolean).join("、");
    }
    return "";
  }

  describe(): string {
    const available = PROFILE_SECTIONS.filter((section) =>
      existsSync(join(this.directory, `${section}.json`)),
    );
    return `${this.directory} (${available.length}/${PROFILE_SECTIONS.length} sections)`;
  }

  collectionCount(namespace: "education" | "project" | "experience"): number {
    const location: ProfileSection = namespace === "project" ? "projects" : namespace;
    const collectionKey = namespace === "project" ? "projects" : namespace;
    const payload = this.loadSection(location);
    return Array.isArray(payload[collectionKey]) ? payload[collectionKey].length : 0;
  }

  private fromArray(
    section: ProfileSection,
    collectionKey: string,
    index: number,
    key: string,
  ): string {
    const payload = this.loadSection(section);
    const collection = Array.isArray(payload[collectionKey]) ? payload[collectionKey] as unknown[] : [];
    const item = collection[index];
    if (!item || typeof item !== "object" || Array.isArray(item)) return "";
    return this.scalar((item as JsonObject)[key]);
  }

  private scalar(value: unknown): string {
    if (typeof value === "boolean") return value ? "是" : "否";
    if (typeof value === "string" || typeof value === "number") return String(value).trim();
    if (Array.isArray(value)) return value.map((item) => this.scalar(item)).filter(Boolean).join("、");
    return "";
  }
}
