import json

from agent.resume_matcher import ResumeMatcher
from agent.profile_loader import ProfileLoader


def write_json(path, payload):
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def test_profile_value_has_priority_over_resume(tmp_path):
    resume_path = tmp_path / "resume.json"
    profile_path = tmp_path / "profile"
    profile_path.mkdir()
    write_json(resume_path, {"basic": {"name": "Legacy Name"}})
    write_json(profile_path / "basic.json", {"name": "Profile Name"})

    matcher = ResumeMatcher(resume_path, profile_path)
    result = matcher.match("basic.name")

    assert result["value"] == "Profile Name"
    assert result["source"] == "profile/basic.json:basic.name"


def test_empty_profile_value_falls_back_to_resume(tmp_path):
    resume_path = tmp_path / "resume.json"
    profile_path = tmp_path / "profile"
    profile_path.mkdir()
    write_json(resume_path, {"basic": {"email": "legacy_at_example.invalid"}})
    write_json(profile_path / "basic.json", {"email": ""})

    result = ResumeMatcher(resume_path, profile_path).match("basic.email")

    assert result["value"] == "legacy_at_example.invalid"
    assert result["source"] == "resume.basic.email"


def test_profile_array_is_selected_by_instance_index(tmp_path):
    resume_path = tmp_path / "resume.json"
    profile_path = tmp_path / "profile"
    profile_path.mkdir()
    write_json(resume_path, {"education": [{"school": "Legacy"}]})
    write_json(
        profile_path / "education.json",
        {"education": [{"school": "School A"}, {"school": "School B"}]},
    )

    matcher = ResumeMatcher(resume_path, profile_path)

    assert matcher.match("education.school", 1)["value"] == "School B"
    assert matcher.instance_count("education.school") == 2


def test_custom_resume_does_not_inherit_default_personal_profile(tmp_path):
    resume_path = tmp_path / "resume.json"
    write_json(resume_path, {"basic": {"name": "Fixture Name"}})

    loader = ProfileLoader(resume_path=resume_path)

    assert loader.sections["basic"] == {}
    assert ResumeMatcher(resume_path).match("basic.name")["value"] == "Fixture Name"


def test_default_profile_supports_skill_list_shape():
    result = ResumeMatcher().match("skill.python")

    assert "Python" in result["value"]
    assert result["source"].startswith("profile/skills.json")
