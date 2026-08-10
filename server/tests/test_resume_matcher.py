from agent.resume_matcher import ResumeMatcher


def test_match_basic_name():
    result = ResumeMatcher().match("basic.name")

    assert result == {
        "field_type": "basic.name",
        "value": "Demo Candidate",
        "source": "profile/basic.json:basic.name",
        "confidence": 1.0,
    }


def test_match_education_school():
    result = ResumeMatcher().match("education.school", instance_index=0)

    assert result == {
        "field_type": "education.school",
        "instanceIndex": 0,
        "value": "Example Graduate University",
        "source": "profile/education.json:education[0].school",
        "confidence": 0.9,
    }


def test_match_skill():
    result = ResumeMatcher().match("skill")

    assert result["field_type"] == "skill"
    assert "Python" in result["value"]
    assert "FastAPI" in result["value"]
    assert result["source"] == "profile/skills.json:skills"
    assert result["confidence"] == 0.9


def test_match_education_major_category():
    result = ResumeMatcher().match("education.major_category", instance_index=0)

    assert result == {
        "field_type": "education.major_category",
        "instanceIndex": 0,
        "value": "计算机类",
        "source": "profile/education.json:education[0].major_category",
        "confidence": 0.9,
    }


def test_match_education_subject_category_second_instance():
    result = ResumeMatcher().match("education.subject_category", instance_index=1)

    assert result == {
        "field_type": "education.subject_category",
        "instanceIndex": 1,
        "value": "工学",
        "source": "profile/education.json:education[1].subject_category",
        "confidence": 0.9,
    }


def test_match_education_summary_fields():
    matcher = ResumeMatcher()

    assert matcher.match("basic.first_degree") == {
        "field_type": "basic.first_degree",
        "value": "本科",
        "source": "profile/basic.json:basic.first_degree",
        "confidence": 1.0,
    }
    assert matcher.match("basic.highest_degree") == {
        "field_type": "basic.highest_degree",
        "value": "硕士",
        "source": "profile/basic.json:basic.highest_degree",
        "confidence": 1.0,
    }
    assert matcher.match("basic.undergraduate_school") == {
        "field_type": "basic.undergraduate_school",
        "value": "Example University",
        "source": "profile/basic.json:basic.undergraduate_school",
        "confidence": 1.0,
    }


def test_match_unknown():
    result = ResumeMatcher().match("unknown")

    assert result == {
        "field_type": "unknown",
        "value": None,
        "confidence": 0,
    }
