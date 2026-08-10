import os
from pathlib import Path
from typing import Any

from agent.profile_loader import ProfileLoader


DIRECT_FIELD_PATHS: dict[str, str] = {
    "basic.name": "resume.basic.name",
    "basic.gender": "resume.basic.gender",
    "basic.identity_document_type": "resume.basic.identity_document_type",
    "basic.phone_type": "resume.basic.phone_type",
    "basic.identity_document_number": "resume.basic.identity_document_number",
    "basic.household_registration": "resume.basic.household_registration",
    "basic.nationality": "resume.basic.nationality",
    "basic.phone": "resume.basic.phone",
    "basic.email": "resume.basic.email",
    "basic.github": "resume.basic.github",
    "basic.age": "resume.basic.age",
    "basic.birthday": "resume.basic.birth_date",
    "basic.birth_date": "resume.basic.birth_date",
    "basic.native_place": "resume.basic.native_place",
    "basic.political_status": "resume.basic.political_status",
    "basic.ethnicity": "resume.basic.ethnicity",
    "basic.marital_status": "resume.basic.marital_status",
    "basic.first_degree": "resume.basic.first_degree",
    "basic.highest_degree": "resume.basic.highest_degree",
    "basic.undergraduate_school": "resume.basic.undergraduate_school",
    "basic.graduation_date": "resume.basic.graduation_date",
    "basic.latest_graduate_school_type": "resume.basic.latest_graduate_school_type",
    "basic.hobbies": "resume.basic.hobbies",
    "basic.languages": "resume.basic.languages",
    "basic.job_intention": "resume.basic.job_intention",
    "basic.expected_monthly_salary": "resume.basic.expected_monthly_salary",
    "basic.expected_annual_salary": "resume.basic.expected_annual_salary",
    "skill.programming_languages": "resume.skills.programming_languages.content",
    "skill.python": "resume.skills.python.content",
    "skill.ai_frameworks": "resume.skills.ai_frameworks.content",
    "skill.deep_learning_frameworks": "resume.skills.deep_learning_frameworks.content",
    "skill.databases": "resume.skills.databases.content",
    "skill.development_tools": "resume.skills.development_tools.content",
    "skill.linux": "resume.skills.linux.content",
    "skill.git": "resume.skills.git.content",
    "skill.cloud_platforms": "resume.skills.cloud_platforms.content",
    "certificate.english": "resume.certificates.english",
    "certificate.professional": "resume.certificates.professional",
    "certificate.name": "resume.certificates.other",
    "research.direction": "resume.research.direction",
    "research.description": "resume.research.description",
    "job_preference.position": "resume.job_preference.position",
    "job_preference.city": "resume.job_preference.city",
    "job_preference.industry": "resume.job_preference.industry",
    "job_preference.business_trip": "resume.job_preference.business_trip",
    "job_preference.overtime": "resume.job_preference.overtime",
    "job_preference.availability": "resume.job_preference.availability",
    "job_preference.salary": "resume.job_preference.salary",
}

ARRAY_FIELD_PATHS: dict[str, tuple[str, str]] = {
    "education.school": ("education", "school"),
    "education.city": ("education", "city"),
    "education.college": ("education", "college"),
    "education.major": ("education", "major"),
    "education.degree": ("education", "degree"),
    "education.education_level": ("education", "education_level"),
    "education.academic_degree": ("education", "academic_degree"),
    "education.start_date": ("education", "start"),
    "education.end_date": ("education", "end"),
    "education.study_mode": ("education", "study_mode"),
    "education.courses": ("education", "courses"),
    "education.description": ("education", "description"),
    "education.major_category": ("education", "major_category"),
    "education.subject_category": ("education", "subject_category"),
    "experience.company": ("experience", "company"),
    "experience.position": ("experience", "position"),
    "experience.department": ("experience", "department"),
    "experience.start_date": ("experience", "start"),
    "experience.end_date": ("experience", "end"),
    "experience.description": ("experience", "description"),
    "experience.internship": ("experience", "description"),
    "project.name": ("project", "name"),
    "project.role": ("project", "role"),
    "project.start_date": ("project", "start"),
    "project.end_date": ("project", "end"),
    "project.description": ("project", "description"),
    "project.tech_stack": ("project", "tech_stack"),
    "project.achievements": ("project", "achievements"),
    "project.responsibilities": ("project", "responsibilities"),
    "experience.project": ("project", "name"),
    "award.name": ("awards", "name"),
    "award.level": ("awards", "level"),
    "award.date": ("awards", "date"),
    "paper.title": ("papers", "title"),
    "paper.type": ("papers", "type"),
    "paper.status": ("papers", "status"),
    "paper.venue": ("papers", "venue"),
    "paper.research_direction": ("papers", "research_direction"),
    "patent.name": ("patents", "name"),
    "patent.number": ("patents", "number"),
    "patent.status": ("patents", "status"),
}

# 学历摘要字段：优先取 basic 显式值，留空时从 education 数组派生。
EDUCATION_SUMMARY_FIELDS = {
    "basic.first_degree",
    "basic.highest_degree",
    "basic.undergraduate_school",
}


class ResumeMatcher:
    def __init__(
        self,
        resume_path: str | Path | None = None,
        profile_path: str | Path | None = None,
    ):
        self.resume_path = Path(resume_path) if resume_path else self._default_resume_path()
        self.profile_loader = ProfileLoader(
            resume_path=self.resume_path if resume_path is not None else None,
            profile_dir=profile_path,
        )
        self.resume = self.profile_loader.resume

    def match(
        self,
        field_type: str,
        instance_index: int | str | dict[str, Any] = 0,
        job_context: str | dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        # Phase 12 job context is accepted but intentionally ignored. Resume-Agent
        # now fills the user's fixed Personal Knowledge Base without JD adaptation.
        if not isinstance(instance_index, int) and job_context is None:
            instance_index = 0
        if not isinstance(instance_index, int) or instance_index < 0:
            return self._unknown()

        if field_type == "skill":
            return self._match_skills()
        if field_type == "self_evaluation":
            return self._match_self_evaluation()
        if field_type in EDUCATION_SUMMARY_FIELDS:
            return self._match_education_summary(field_type)

        source = DIRECT_FIELD_PATHS.get(field_type)
        if source is not None:
            return self._match_path(field_type, source, 1.0)

        array_path = ARRAY_FIELD_PATHS.get(field_type)
        if array_path is not None:
            root, key = array_path
            return self._match_array_path(field_type, root, instance_index, key, 0.9)

        return self._unknown()

    def instance_count(
        self,
        field_type: str,
        job_context: str | dict[str, Any] | None = None,
    ) -> int | None:
        root = self._array_root_for_field_type(field_type)
        if root is None:
            return None
        return self.profile_loader.array_count(root)

    @staticmethod
    def _array_root_for_field_type(field_type: str) -> str | None:
        if field_type.startswith("education."):
            return "education"
        if field_type == "experience.project" or field_type.startswith("project."):
            return "project"
        if field_type.startswith("experience."):
            return "experience"
        if field_type.startswith("award."):
            return "awards"
        if field_type.startswith("paper."):
            return "papers"
        if field_type.startswith("patent."):
            return "patents"
        return None

    def _match_array_path(
        self,
        field_type: str,
        root: str,
        instance_index: int,
        key: str,
        confidence: float,
    ) -> dict[str, Any]:
        resolved = self.profile_loader.resolve_array_value(root, instance_index, key)
        value = resolved.value
        if value in (None, "", []):
            return self._unknown()
        value = self._normalize_value(value)
        if value in (None, ""):
            return self._unknown()
        return {
            "field_type": field_type,
            "instanceIndex": instance_index,
            "value": value,
            "source": resolved.source,
            "confidence": confidence,
        }

    def _match_path(self, field_type: str, source: str, confidence: float) -> dict[str, Any]:
        resolved = self.profile_loader.resolve_path(source)
        value = resolved.value
        if value in (None, "", []):
            return self._unknown()
        value = self._normalize_value(value)
        if value in (None, ""):
            return self._unknown()
        return {
            "field_type": field_type,
            "value": value,
            "source": resolved.source,
            "confidence": confidence,
        }

    def _match_skills(self) -> dict[str, Any]:
        values, source = self.profile_loader.skill_values()
        value = "\n".join(values)
        if not value:
            return self._unknown()
        return {"field_type": "skill", "value": value, "source": source, "confidence": 0.9}

    def _match_self_evaluation(self) -> dict[str, Any]:
        resolved = self.profile_loader.resolve("resume.basic.self_evaluation")
        value = self._normalize_value(resolved.value)
        if not value:
            return self._unknown()
        return {
            "field_type": "self_evaluation",
            "value": value,
            "source": resolved.source,
            "confidence": 1.0,
        }

    def _match_education_summary(self, field_type: str) -> dict[str, Any]:
        # 1) basic 显式值优先。
        direct = self._match_path(field_type, DIRECT_FIELD_PATHS[field_type], 1.0)
        if direct["field_type"] != "unknown":
            return direct

        # 2) 留空则从 education 数组派生。
        education = self.profile_loader.profile.get("education", [])
        records = [item for item in education if isinstance(item, dict)]
        if not records:
            return self._unknown()

        if field_type == "basic.undergraduate_school":
            entry = self._find_bachelor(records) or self._earliest(records)
            value = entry.get("school")
        elif field_type == "basic.first_degree":
            entry = self._find_bachelor(records) or self._earliest(records)
            value = entry.get("education_level") or entry.get("degree")
        else:  # basic.highest_degree
            entry = self._highest(records)
            value = entry.get("education_level") or entry.get("degree")
        value = self._normalize_value(value)
        if value in (None, ""):
            return self._unknown()
        return {
            "field_type": field_type,
            "value": value,
            "source": "education-derived",
            "confidence": 0.9,
        }

    @staticmethod
    def _degree_level(text: str) -> int:
        if "博士" in text:
            return 4
        if "硕士" in text:
            return 3
        if "本科" in text:
            return 2
        if "专" in text:
            return 1  # 大专/专科/高职
        return 0

    @classmethod
    def _find_bachelor(cls, records: list[dict[str, Any]]) -> dict[str, Any] | None:
        for record in records:
            text = f"{record.get('education_level', '')} {record.get('degree', '')}"
            if "本科" in text:
                return record
        return None

    @classmethod
    def _earliest(cls, records: list[dict[str, Any]]) -> dict[str, Any]:
        return min(records, key=lambda record: str(record.get("start") or ""))

    @classmethod
    def _highest(cls, records: list[dict[str, Any]]) -> dict[str, Any]:
        return max(records, key=lambda record: cls._degree_level(
            f"{record.get('education_level', '')} {record.get('degree', '')}"
        ))

    @staticmethod
    def _normalize_value(value: Any) -> Any:
        if isinstance(value, list):
            return "\n".join(str(part) for part in value if part)
        return value

    @staticmethod
    def _default_resume_path() -> Path:
        default_knowledge_dir = Path(__file__).resolve().parents[1] / "knowledge"
        knowledge_dir = Path(
            os.getenv("RESUME_AGENT_KNOWLEDGE_DIR", str(default_knowledge_dir))
        ).expanduser()
        return knowledge_dir / "resume.json"

    @staticmethod
    def _unknown() -> dict[str, Any]:
        return {"field_type": "unknown", "value": None, "confidence": 0}
