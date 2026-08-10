import json
import os
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class ResolvedProfileValue:
    value: Any
    source: str


class ProfileLoader:
    """Unified Personal Knowledge Base reader with resume.json fallback."""

    SECTION_FILES = {
        "basic": "basic.json",
        "education": "education.json",
        "projects": "projects.json",
        "experience": "experience.json",
        "skills": "skills.json",
        "certificates": "certificates.json",
        "research": "research.json",
        "preferences": "preferences.json",
    }

    def __init__(
        self,
        resume_path: str | Path | None = None,
        profile_dir: str | Path | None = None,
    ):
        default_knowledge_dir = Path(__file__).resolve().parents[1] / "knowledge"
        knowledge_dir = Path(
            os.getenv("RESUME_AGENT_KNOWLEDGE_DIR", str(default_knowledge_dir))
        ).expanduser()
        self.resume_path = Path(resume_path) if resume_path else knowledge_dir / "resume.json"
        if profile_dir is not None:
            self.profile_dir = Path(profile_dir)
        elif resume_path is None:
            self.profile_dir = knowledge_dir / "profile"
        else:
            # Isolated/custom resume fixtures must not inherit real personal data.
            self.profile_dir = knowledge_dir / "__disabled_profile__"
        self._reload_lock = threading.RLock()
        self.resume: dict[str, Any] = {}
        self.sections: dict[str, dict[str, Any]] = {}
        self.profile: dict[str, Any] = {}
        self.reload()

    def reload(self) -> None:
        """Atomically refresh the in-memory profile used by ResumeMatcher."""
        with self._reload_lock:
            resume = self._load_json(self.resume_path, required=True)
            sections = {
                name: self._load_json(self.profile_dir / filename, required=False)
                for name, filename in self.SECTION_FILES.items()
            }
            self.resume = resume
            self.sections = sections
            self.profile = self._compatibility_view(sections)

    @staticmethod
    def _compatibility_view(
        sections: dict[str, dict[str, Any]],
    ) -> dict[str, Any]:
        # Read-only compatibility view for deprecated Phase 12 modules. The
        # ResumeMatcher itself only uses get/resolve/resolve_array_value.
        return {
            "basic": sections["basic"],
            "education": sections["education"].get("education", []),
            "project": sections["projects"].get("projects", []),
            "experience": sections["experience"].get("experience", []),
            "skill": sections["skills"].get("skills", []),
            "award": sections["certificates"].get("awards", []),
            "certificate": sections["certificates"].get("certificates", []),
            "research": sections["research"].get("research", []),
            "preference": sections["preferences"],
        }

    def get(self, path: str, instance_index: int = 0) -> Any:
        return self.resolve(path, instance_index).value

    def resolve(self, path: str, instance_index: int = 0) -> ResolvedProfileValue:
        normalized = path.removeprefix("profile.").removeprefix("resume.")
        parts = normalized.split(".")
        if not parts or not parts[0]:
            return ResolvedProfileValue(None, "")

        root = parts[0]
        key = parts[1] if len(parts) > 1 else ""
        if root in {"education", "project", "experience", "awards", "papers", "patents"}:
            return self.resolve_array_value(root, instance_index, key)
        if root in {"skill", "skills"}:
            return self._resolve_skill(key)
        if root in {"certificate", "certificates"}:
            return self._resolve_certificate(key)
        if root in {"preference", "job_preference"}:
            return self._resolve_preference(key)
        if root == "research":
            return self._resolve_research(key)

        if root == "basic":
            profile_value = self._dict_path(self.sections["basic"], parts[1:])
            if not self._empty(profile_value):
                return ResolvedProfileValue(profile_value, f"profile/basic.json:{normalized}")

        resume_value = self._dict_path(self.resume, parts)
        return ResolvedProfileValue(resume_value, f"resume.{normalized}")

    def resolve_path(self, source: str) -> ResolvedProfileValue:
        return self.resolve(source)

    def resolve_array_value(
        self,
        root: str,
        instance_index: int,
        key: str,
    ) -> ResolvedProfileValue:
        profile_items, source_file, profile_root = self._profile_array(root)
        if instance_index >= 0 and instance_index < len(profile_items):
            item = profile_items[instance_index]
            if isinstance(item, dict) and not self._empty(item.get(key)):
                return ResolvedProfileValue(
                    item[key],
                    f"profile/{source_file}:{profile_root}[{instance_index}].{key}",
                )

        resume_root = {"awards": "awards", "papers": "papers", "patents": "patents"}.get(root, root)
        resume_items = self.resume.get(resume_root, [])
        if isinstance(resume_items, list) and 0 <= instance_index < len(resume_items):
            item = resume_items[instance_index]
            if isinstance(item, dict):
                return ResolvedProfileValue(
                    item.get(key),
                    f"resume.{resume_root}[{instance_index}].{key}",
                )
        return ResolvedProfileValue(None, "")

    def array_count(self, root: str) -> int:
        profile_items, _source_file, _profile_root = self._profile_array(root)
        if profile_items:
            return len(profile_items)
        resume_items = self.resume.get(root, [])
        return len(resume_items) if isinstance(resume_items, list) else 0

    def skill_values(self) -> tuple[list[str], str]:
        skills = self._skills()
        if skills:
            values = [
                f"{item['name']}（{item['level']}）" if item.get("level") else str(item["name"])
                for item in skills
                if item.get("name")
            ]
            return values, "profile/skills.json:skills"

        resume_skills = self.resume.get("skills", {})
        if isinstance(resume_skills, dict):
            return [
                str(item.get("content", ""))
                for item in resume_skills.values()
                if isinstance(item, dict) and item.get("content")
            ], "resume.skills"
        return [], ""

    def _resolve_skill(self, key: str) -> ResolvedProfileValue:
        skills = self._skills()
        selectors = {
            "python": lambda item: str(item.get("name", "")).casefold() == "python",
            "programming_languages": lambda item: item.get("category") == "programming",
            "ai_frameworks": lambda item: item.get("category") == "AI",
            "deep_learning_frameworks": lambda item: item.get("name") in {"PyTorch"},
            "databases": lambda item: item.get("category") == "database",
            "development_tools": lambda item: item.get("category") == "tool",
            "linux": lambda item: item.get("name") == "Linux",
            "git": lambda item: item.get("name") == "Git",
            "cloud_platforms": lambda _item: False,
        }
        selector = selectors.get(key)
        if selector is not None:
            names = [str(item["name"]) for item in skills if item.get("name") and selector(item)]
            if names:
                return ResolvedProfileValue("、".join(names), f"profile/skills.json:skills.{key}")

        legacy = self.resume.get("skills", {})
        legacy_key = "programming_languages" if key == "python" else key
        if isinstance(legacy, dict):
            value = legacy.get(legacy_key, {})
            if isinstance(value, dict) and value.get("content"):
                return ResolvedProfileValue(value["content"], f"resume.skills.{legacy_key}.content")
        return ResolvedProfileValue(None, "")

    def _resolve_certificate(self, key: str) -> ResolvedProfileValue:
        certificates = self.sections["certificates"].get("certificates", [])
        if isinstance(certificates, list):
            if key == "name":
                values = [str(item.get("name")) for item in certificates if isinstance(item, dict) and item.get("name")]
            else:
                values = [
                    str(item.get("name"))
                    for item in certificates
                    if isinstance(item, dict) and item.get("type") == key and item.get("name")
                ]
            if values:
                return ResolvedProfileValue("\n".join(values), f"profile/certificates.json:certificates.{key}")

        resume_certificates = self.resume.get("certificates", {})
        if isinstance(resume_certificates, dict):
            resume_key = "other" if key == "name" else key
            value = resume_certificates.get(resume_key)
            if not self._empty(value):
                return ResolvedProfileValue(value, f"resume.certificates.{resume_key}")
        return ResolvedProfileValue(None, "")

    def _resolve_preference(self, key: str) -> ResolvedProfileValue:
        key_map = {"position": "target_roles", "city": "locations"}
        profile_key = key_map.get(key, key)
        value = self.sections["preferences"].get(profile_key)
        if not self._empty(value):
            return ResolvedProfileValue(value, f"profile/preferences.json:{profile_key}")
        fallback = self.resume.get("job_preference", {})
        if isinstance(fallback, dict):
            return ResolvedProfileValue(fallback.get(key), f"resume.job_preference.{key}")
        return ResolvedProfileValue(None, "")

    def _resolve_research(self, key: str) -> ResolvedProfileValue:
        research = self.sections["research"].get("research", [])
        if isinstance(research, list):
            values = [
                str(item.get(key))
                for item in research
                if isinstance(item, dict) and item.get(key)
            ]
            if values:
                return ResolvedProfileValue(values, f"profile/research.json:research[].{key}")
        fallback = self.resume.get("research", {})
        if isinstance(fallback, dict):
            return ResolvedProfileValue(fallback.get(key), f"resume.research.{key}")
        return ResolvedProfileValue(None, "")

    def _profile_array(self, root: str) -> tuple[list[Any], str, str]:
        mapping = {
            "education": ("education", "education.json", "education"),
            "project": ("projects", "projects.json", "projects"),
            "experience": ("experience", "experience.json", "experience"),
            "awards": ("certificates", "certificates.json", "awards"),
            "papers": ("research", "research.json", "papers"),
            "patents": ("research", "research.json", "patents"),
        }
        section, filename, key = mapping.get(root, (root, f"{root}.json", root))
        value = self.sections.get(section, {}).get(key, [])
        return (value if isinstance(value, list) else []), filename, key

    def _skills(self) -> list[dict[str, Any]]:
        value = self.sections["skills"].get("skills", [])
        return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []

    @staticmethod
    def _dict_path(data: Any, parts: list[str]) -> Any:
        current = data
        for part in parts:
            if not isinstance(current, dict):
                return None
            current = current.get(part)
        return current

    @staticmethod
    def _empty(value: Any) -> bool:
        return value in (None, "", [], {})

    @staticmethod
    def _load_json(path: Path, required: bool) -> dict[str, Any]:
        if not path.exists():
            if required:
                raise FileNotFoundError(path)
            return {}
        with path.open("r", encoding="utf-8") as file:
            payload = json.load(file)
        if not isinstance(payload, dict):
            raise ValueError(f"Expected JSON object in {path}")
        return payload
