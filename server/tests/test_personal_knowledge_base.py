import json
import os
from pathlib import Path

from agent.profile_loader import ProfileLoader
from agent.resume_matcher import ResumeMatcher


PROFILE_FILES = {
    "basic.json",
    "education.json",
    "projects.json",
    "experience.json",
    "skills.json",
    "certificates.json",
    "research.json",
    "preferences.json",
}


def test_profile_directory_has_all_product_files():
    profile_dir = Path(os.environ["RESUME_AGENT_KNOWLEDGE_DIR"]) / "profile"

    assert {path.name for path in profile_dir.glob("*.json")} == PROFILE_FILES
    assert (Path(__file__).resolve().parents[1] / "knowledge" / "profile_schema.json").exists()


def test_profile_loader_public_get_api():
    loader = ProfileLoader()

    assert loader.get("basic.name")
    assert loader.get("education.school")
    assert loader.get("project.name")
    assert "Python" in loader.get("skill.python")


def test_resume_matcher_reads_required_profile_fields():
    matcher = ResumeMatcher()

    assert matcher.match("basic.name")["source"].startswith("profile/basic.json")
    assert matcher.match("education.school")["source"].startswith("profile/education.json")
    assert matcher.match("project.name")["source"].startswith("profile/projects.json")
    assert matcher.match("skill.python")["source"].startswith("profile/skills.json")


def test_unknown_field_stays_unknown():
    assert ResumeMatcher().match("not.a.real.field") == {
        "field_type": "unknown",
        "value": None,
        "confidence": 0,
    }


def test_empty_profile_value_falls_back_to_resume(tmp_path):
    resume_path = tmp_path / "resume.json"
    profile_dir = tmp_path / "profile"
    profile_dir.mkdir()
    resume_path.write_text(
        json.dumps({"basic": {"name": "Legacy Name"}}),
        encoding="utf-8",
    )
    (profile_dir / "basic.json").write_text(
        json.dumps({"name": ""}),
        encoding="utf-8",
    )

    result = ResumeMatcher(resume_path, profile_dir).match("basic.name")

    assert result["value"] == "Legacy Name"
    assert result["source"] == "resume.basic.name"


def test_education_summary_fields_derive_from_education_when_basic_empty(tmp_path):
    resume_path = tmp_path / "resume.json"
    profile_dir = tmp_path / "profile"
    profile_dir.mkdir()
    resume_path.write_text(json.dumps({"basic": {}}), encoding="utf-8")
    (profile_dir / "basic.json").write_text(
        json.dumps({"name": "Demo Candidate"}),
        encoding="utf-8",
    )
    (profile_dir / "education.json").write_text(
        json.dumps({
            "education": [
                {"school": "Example Graduate University", "degree": "硕士", "education_level": "硕士研究生", "start": "2023.09", "end": "2026.06"},
                {"school": "Example University", "degree": "本科", "education_level": "本科", "start": "2019.09", "end": "2023.06"},
            ]
        }),
        encoding="utf-8",
    )

    matcher = ResumeMatcher(resume_path, profile_dir)

    assert matcher.match("basic.first_degree")["value"] == "本科"
    assert matcher.match("basic.highest_degree")["value"] == "硕士研究生"
    assert matcher.match("basic.undergraduate_school")["value"] == "Example University"
    assert matcher.match("basic.first_degree")["source"] == "education-derived"
    assert matcher.match("basic.first_degree")["confidence"] == 0.9
