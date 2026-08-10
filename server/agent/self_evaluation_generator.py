from typing import Any

from agent.job_analyzer import JobAnalyzer
from knowledge.profile_loader import ProfileLoader


class SelfEvaluationGenerator:
    """Builds deterministic job-focused text from local profile templates."""

    def __init__(self, profile_loader: ProfileLoader, job_analyzer: JobAnalyzer | None = None):
        self.profile_loader = profile_loader
        self.job_analyzer = job_analyzer or JobAnalyzer()

    def generate(self, job_context: Any) -> str:
        analysis = self.job_analyzer.normalize_context(job_context)
        if analysis is None or analysis.get("job_type") == "通用":
            return self._default_text()

        job_type = str(analysis["job_type"])
        job_profile = self.job_analyzer.profiles.get(job_type, {})
        focus = str(job_profile.get("evaluation_focus", "")).strip()
        supporting = self._supporting_sentence(job_type)
        base = self._default_items()
        parts = [part for part in [focus, supporting, base[-1] if base else ""] if part]
        return "\n".join(dict.fromkeys(parts))

    def _supporting_sentence(self, job_type: str) -> str:
        sentences = {
            "AI算法工程师": "能够完成模型应用、知识库构建、Agent流程设计、推理服务和部署验证闭环。",
            "后端开发": "能够完成API服务、实时数据链路、权限审计、容器部署和系统工程化落地。",
            "科研算法": "具有计算机视觉、异常检测、模型训练、实验分析和论文科研实践。",
            "地球物理算法": "能够结合物理方程约束、神经网络训练和数值实验开展正反演算法研究。",
        }
        return sentences.get(job_type, "")

    def _default_items(self) -> list[str]:
        value = self.profile_loader.resume.get("self_evaluation", [])
        if isinstance(value, list):
            return [str(item) for item in value if item]
        return [str(value)] if value else []

    def _default_text(self) -> str:
        return "\n".join(self._default_items())
