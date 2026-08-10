import pytest

from agent.resume_matcher import ARRAY_FIELD_PATHS, DIRECT_FIELD_PATHS, ResumeMatcher
from schemas.field_schema import FieldType


MATCHABLE_FIELDS = [
    ("basic.name", 0),
    ("basic.gender", 0),
    ("basic.age", 0),
    ("basic.phone", 0),
    ("basic.email", 0),
    ("basic.github", 0),
    ("education.school", 0),
    ("education.major", 0),
    ("education.degree", 0),
    ("education.education_level", 0),
    ("education.academic_degree", 0),
    ("education.start_date", 0),
    ("education.end_date", 0),
    ("education.courses", 0),
    ("education.description", 0),
    ("project.name", 0),
    ("project.role", 0),
    ("project.start_date", 1),
    ("project.end_date", 1),
    ("project.description", 0),
    ("project.tech_stack", 0),
    ("project.achievements", 0),
    ("project.responsibilities", 0),
    ("skill", 0),
    ("skill.programming_languages", 0),
    ("skill.python", 0),
    ("skill.ai_frameworks", 0),
    ("skill.deep_learning_frameworks", 0),
    ("skill.databases", 0),
    ("skill.development_tools", 0),
    ("skill.linux", 0),
    ("skill.git", 0),
    ("award.name", 0),
    ("paper.title", 0),
    ("paper.type", 0),
    ("paper.venue", 0),
    ("paper.research_direction", 0),
    ("research.direction", 0),
    ("research.description", 0),
    ("self_evaluation", 0),
]


@pytest.mark.parametrize(("field_type", "instance_index"), MATCHABLE_FIELDS)
def test_expanded_resume_knowledge_returns_value(field_type, instance_index):
    result = ResumeMatcher().match(field_type, instance_index=instance_index)

    assert result["field_type"] == field_type
    assert result["value"] not in (None, "", [])
    assert result["confidence"] >= 0.9


def test_second_education_and_project_instances_remain_matchable():
    matcher = ResumeMatcher()

    assert matcher.match("education.school", 1)["value"] == "Example University"
    assert matcher.match("project.name", 1)["value"]
    assert matcher.instance_count("education.school") == 2
    assert matcher.instance_count("project.name") == 4


@pytest.mark.parametrize(
    "field_type",
    [
        "basic.birth_date",
        "basic.native_place",
        "basic.political_status",
        "basic.ethnicity",
        "basic.marital_status",
        "certificate.english",
    ],
)
def test_unknown_personal_facts_are_not_invented(field_type):
    assert ResumeMatcher().match(field_type) == {
        "field_type": "unknown",
        "value": None,
        "confidence": 0,
    }


def test_field_type_keeps_legacy_values_and_adds_expanded_vocabulary():
    values = {field_type.value for field_type in FieldType}

    assert {"basic.name", "basic.phone", "basic.email", "experience.project"} <= values
    assert {
        "basic.birth_date",
        "education.description",
        "project.tech_stack",
        "skill.python",
        "certificate.english",
        "paper.title",
        "research.direction",
        "patent.name",
        "job_preference.city",
    } <= values


def test_every_business_field_type_has_a_matcher_route():
    business_types = {field_type.value for field_type in FieldType} - {"unknown"}
    implemented_types = (
        set(DIRECT_FIELD_PATHS)
        | set(ARRAY_FIELD_PATHS)
        | {"skill", "self_evaluation"}
    )

    assert implemented_types == business_types
