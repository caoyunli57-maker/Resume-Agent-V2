import json

from agent.resume_matcher import ResumeMatcher
from api.api_server import generate_fill_plan
from schemas.fill_plan_schema import FieldCandidate


def test_resume_matcher_reads_education_instances(tmp_path):
    resume_path = tmp_path / "resume.json"
    resume_path.write_text(
        json.dumps(
            {
                "education": [
                    {"school": "School A", "major": "Major A"},
                    {"school": "School B", "major": "Major B"},
                ],
                "experience": [],
                "project": [],
            }
        ),
        encoding="utf-8",
    )
    matcher = ResumeMatcher(resume_path)

    first = matcher.match("education.school", instance_index=0)
    second = matcher.match("education.school", instance_index=1)

    assert first["value"] == "School A"
    assert first["instanceIndex"] == 0
    assert first["source"] == "resume.education[0].school"
    assert second["value"] == "School B"
    assert second["instanceIndex"] == 1
    assert second["source"] == "resume.education[1].school"
    assert matcher.instance_count("education.school") == 2


def test_resume_matcher_rejects_out_of_range_instance(tmp_path):
    resume_path = tmp_path / "resume.json"
    resume_path.write_text(
        json.dumps({"education": [{"school": "School A"}]}),
        encoding="utf-8",
    )
    result = ResumeMatcher(resume_path).match("education.school", instance_index=1)
    assert result == {"field_type": "unknown", "value": None, "confidence": 0}


def test_fill_plan_expands_single_template_for_resume_array(monkeypatch):
    monkeypatch.setattr(
        "api.api_server.qwen_client.generate",
        lambda _prompt: (
            '[{"elementId":"field-school","field_type":"education.school",'
            '"confidence":0.95}]'
        ),
    )
    plans = generate_fill_plan(
        [
            FieldCandidate(
                elementId="field-school",
                label="学校",
                type="text",
                context="section:教育经历;group:education-group;instanceIndex:0;groupTotal:1",
            )
        ]
    )
    assert [plan.instanceIndex for plan in plans] == [0, 1]
    assert [plan.elementId for plan in plans] == ["field-school", "field-school"]


def test_fill_plan_maps_existing_second_instance(monkeypatch):
    monkeypatch.setattr(
        "api.api_server.qwen_client.generate",
        lambda _prompt: (
            '[{"elementId":"field-school-2","field_type":"education.school",'
            '"confidence":0.95}]'
        ),
    )
    plans = generate_fill_plan(
        [
            FieldCandidate(
                elementId="field-school-2",
                label="学校",
                type="text",
                context="section:教育经历;group:education-group;instanceIndex:1;groupTotal:2",
            )
        ]
    )
    assert len(plans) == 1
    assert plans[0].instanceIndex == 1
