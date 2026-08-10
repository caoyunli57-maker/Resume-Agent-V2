from schemas.field_schema import AnalyzeFieldRequest, AnalyzeFieldResponse


def test_analyze_field_request_accepts_name_element():
    request = AnalyzeFieldRequest(
        element={
            "tag": "input",
            "type": "text",
            "placeholder": "请输入姓名",
            "label": "姓名",
            "name": "",
            "id": "",
        },
        context="",
    )

    assert request.element.label == "姓名"


def test_analyze_field_response_validates_known_field_type():
    response = AnalyzeFieldResponse(
        field_type="basic.name",
        confidence=0.98,
        reason="label和placeholder均表明该字段为姓名",
        requires_resume_data=True,
    )

    assert response.field_type == "basic.name"


def test_analyze_field_response_accepts_education_and_summary_field_types():
    field_types = [
        "education.major_category",
        "education.subject_category",
        "basic.first_degree",
        "basic.highest_degree",
        "basic.undergraduate_school",
    ]

    for field_type in field_types:
        response = AnalyzeFieldResponse(
            field_type=field_type,
            confidence=0.95,
            reason="新扩展字段类型",
            requires_resume_data=True,
        )
        assert response.field_type.value == field_type
