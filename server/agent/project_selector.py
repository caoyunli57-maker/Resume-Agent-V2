from typing import Any

from agent.job_analyzer import JobAnalyzer
from knowledge.profile_loader import ProfileLoader


class ProjectSelector:
    def __init__(self, profile_loader: ProfileLoader, job_analyzer: JobAnalyzer | None = None):
        self.profile_loader = profile_loader
        self.job_analyzer = job_analyzer or JobAnalyzer()

    def select(self, job_context: Any) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
        projects = self._projects()
        analysis = self.job_analyzer.normalize_context(job_context)
        if analysis is None:
            return projects, None

        by_id = {
            str(project.get("id")): project
            for project in projects
            if project.get("id")
        }
        selected: list[dict[str, Any]] = []
        for project_id in analysis.get("recommended_projects", []):
            project = by_id.get(str(project_id))
            if project is not None and project not in selected:
                selected.append(project)

        keywords = [str(keyword).casefold() for keyword in analysis.get("keywords", [])]
        remaining = [project for project in projects if project not in selected]
        remaining.sort(
            key=lambda project: self._keyword_score(project, keywords),
            reverse=True,
        )
        selected.extend(remaining)
        return selected, analysis

    def value(
        self,
        key: str,
        instance_index: int,
        job_context: Any,
    ) -> tuple[Any, str] | None:
        projects, _analysis = self.select(job_context)
        if instance_index >= len(projects):
            return None
        project = projects[instance_index]
        value = project.get(key)
        if value in (None, "", []):
            return None
        project_id = project.get("id", instance_index)
        return value, f"profile.project[{project_id}].{key}"

    def count(self, job_context: Any) -> int:
        projects, _analysis = self.select(job_context)
        return len(projects)

    def _projects(self) -> list[dict[str, Any]]:
        profile_projects = self.profile_loader.profile.get("project", [])
        if isinstance(profile_projects, list) and profile_projects:
            return [project for project in profile_projects if isinstance(project, dict)]
        resume_projects = self.profile_loader.resume.get("project", [])
        if isinstance(resume_projects, list):
            return [project for project in resume_projects if isinstance(project, dict)]
        return []

    @staticmethod
    def _keyword_score(project: dict[str, Any], keywords: list[str]) -> int:
        text = " ".join(
            str(value) if not isinstance(value, list) else " ".join(map(str, value))
            for value in project.values()
        ).casefold()
        return sum(1 for keyword in keywords if keyword and keyword in text)
