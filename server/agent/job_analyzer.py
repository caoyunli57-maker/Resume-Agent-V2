import json
from pathlib import Path
from typing import Any


class JobAnalyzer:
    """Deterministic local job classifier backed by knowledge/job_profiles.json."""

    def __init__(self, profiles_path: str | Path | None = None):
        self.profiles_path = (
            Path(profiles_path)
            if profiles_path
            else Path(__file__).resolve().parents[1] / "knowledge" / "job_profiles.json"
        )
        with self.profiles_path.open("r", encoding="utf-8") as file:
            payload = json.load(file)
        if not isinstance(payload, dict):
            raise ValueError("job_profiles.json must contain a JSON object")
        self.profiles: dict[str, dict[str, Any]] = payload

    def analyze(self, job_name: str, job_description: str = "") -> dict[str, Any]:
        text = f"{job_name} {job_description}".strip()
        normalized = text.casefold()
        best_type = "通用"
        best_score = 0

        for job_type, profile in self.profiles.items():
            score = 0
            names = [job_type, *profile.get("aliases", [])]
            for name in names:
                if str(name).casefold() in normalized:
                    score += 5
            for keyword in profile.get("keywords", []):
                if str(keyword).casefold() in normalized:
                    score += 1
            if score > best_score:
                best_type = job_type
                best_score = score

        if best_type == "通用":
            return {
                "job_type": "通用",
                "keywords": [],
                "recommended_projects": [],
            }

        selected = self.profiles[best_type]
        present_keywords = [
            keyword
            for keyword in selected.get("keywords", [])
            if str(keyword).casefold() in normalized
        ]
        return {
            "job_type": best_type,
            "keywords": present_keywords or list(selected.get("keywords", [])),
            "recommended_projects": list(selected.get("preferred_projects", [])),
        }

    def normalize_context(self, job_context: Any) -> dict[str, Any] | None:
        if job_context is None:
            return None
        if isinstance(job_context, str):
            return self.analyze(job_context)
        if not isinstance(job_context, dict):
            raise TypeError("job_context must be a string, dict, or None")
        if job_context.get("job_type"):
            job_type = str(job_context["job_type"])
            profile = self.profiles.get(job_type, {})
            return {
                "job_type": job_type,
                "keywords": list(job_context.get("keywords") or profile.get("keywords", [])),
                "recommended_projects": list(
                    job_context.get("recommended_projects")
                    or profile.get("preferred_projects", [])
                ),
            }
        return self.analyze(
            str(job_context.get("job_name") or job_context.get("job_title") or ""),
            str(job_context.get("job_description") or job_context.get("description") or ""),
        )
