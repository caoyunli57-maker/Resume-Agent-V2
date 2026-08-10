from api.api_server import generate_fill_plan
from schemas.fill_plan_schema import FieldCandidate


def test_generate_fill_plan_returns_name_plan(monkeypatch):
    def fake_generate(prompt: str) -> str:
        assert "请输入姓名" in prompt
        return (
            '[{"elementId":"field-name","field_type":"basic.name","confidence":0.98,'
            '"reason":"label和placeholder均表明该字段为姓名",'
            '"requires_resume_data":true}]'
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    plans = generate_fill_plan(
        [
            FieldCandidate(
                elementId="field-name",
                field="姓名",
                tag="input",
                type="text",
                placeholder="请输入姓名",
                label="姓名",
                name="",
                id="",
                context="",
            )
        ]
    )

    assert len(plans) == 1
    assert plans[0].model_dump(exclude_none=True) == {
        "elementId": "field-name",
        "field": "姓名",
        "field_type": "basic.name",
        "value": "Demo Candidate",
        "action": "fill",
        "confidence": 0.98,
    }


def test_generate_fill_plan_maps_major_category_field(monkeypatch):
    def fake_generate(prompt: str) -> str:
        assert "专业类别" in prompt
        return (
            '[{"elementId":"field-major-category","field_type":"education.major_category",'
            '"confidence":0.95,"reason":"label表明为专业类别",'
            '"requires_resume_data":true}]'
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    plans = generate_fill_plan(
        [
            FieldCandidate(
                elementId="field-major-category",
                field="专业类别",
                tag="input",
                type="text",
                placeholder="请选择专业类别",
                label="专业类别",
                name="",
                id="",
                context="instanceIndex:0;groupTotal:2;",
            )
        ]
    )

    assert len(plans) == 1
    assert plans[0].model_dump(exclude_none=True) == {
        "elementId": "field-major-category",
        "field": "专业类别",
        "field_type": "education.major_category",
        "instanceIndex": 0,
        "value": "计算机类",
        "action": "fill",
        "confidence": 0.9,
    }


def test_generate_fill_plan_batches_multiple_fields_in_one_qwen_call(monkeypatch):
    calls = []

    def fake_generate(prompt: str) -> str:
        calls.append(prompt)
        return (
            '[{"elementId":"field-name","field_type":"basic.name",'
            '"confidence":0.98},'
            '{"elementId":"field-phone","field_type":"basic.phone",'
            '"confidence":0.95}]'
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    plans = generate_fill_plan(
        [
            FieldCandidate(elementId="field-name", label="姓名", type="text"),
            FieldCandidate(elementId="field-phone", label="手机号", type="text"),
        ]
    )

    assert len(calls) == 1
    assert [plan.elementId for plan in plans] == ["field-name", "field-phone"]
    assert [plan.field_type for plan in plans] == ["basic.name", "basic.phone"]


def test_generate_fill_plan_falls_back_to_single_field_mode(monkeypatch):
    calls = []

    def fake_generate(prompt: str) -> str:
        calls.append(prompt)
        if len(calls) == 1:
            return "invalid batch output"
        if "手机号" in prompt:
            return (
                '{"field_type":"basic.phone","confidence":0.95,'
                '"reason":"手机号字段","requires_resume_data":true}'
            )
        return (
            '{"field_type":"basic.name","confidence":0.98,'
            '"reason":"姓名字段","requires_resume_data":true}'
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    plans = generate_fill_plan(
        [
            FieldCandidate(elementId="field-name", label="姓名", type="text"),
            FieldCandidate(elementId="field-phone", label="手机号", type="text"),
        ]
    )

    assert len(calls) == 3
    assert [plan.field_type for plan in plans] == ["basic.name", "basic.phone"]


def test_generate_fill_plan_falls_back_only_for_missing_batch_item(monkeypatch):
    calls = []

    def fake_generate(prompt: str) -> str:
        calls.append(prompt)
        if len(calls) == 1:
            return (
                '[{"elementId":"field-name","field_type":"basic.name",'
                '"confidence":0.98,"reason":"姓名字段","requires_resume_data":true}]'
            )
        return (
            '{"field_type":"basic.phone","confidence":0.95,'
            '"reason":"手机号字段","requires_resume_data":true}'
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    plans = generate_fill_plan(
        [
            FieldCandidate(elementId="field-name", label="姓名", type="text"),
            FieldCandidate(elementId="field-phone", label="手机号", type="text"),
        ]
    )

    assert len(calls) == 2
    assert [plan.field_type for plan in plans] == ["basic.name", "basic.phone"]


def test_generate_fill_plan_downgrades_invalid_batch_field_type(monkeypatch):
    calls = []

    def fake_generate(prompt: str) -> str:
        calls.append(prompt)
        if len(calls) == 1:
            return (
                '[{"elementId":"field-name","field_type":"basic.name",'
                '"confidence":0.98,"reason":"姓名字段","requires_resume_data":true},'
                '{"elementId":"field-phone","field_type":"not-allowed",'
                '"confidence":0.95,"reason":"无效类型","requires_resume_data":true}]'
            )
        raise AssertionError("Invalid field type should not trigger a second Qwen call")

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    plans = generate_fill_plan(
        [
            FieldCandidate(elementId="field-name", label="姓名", type="text"),
            FieldCandidate(elementId="field-phone", label="手机号", type="text"),
        ]
    )

    assert len(calls) == 1
    assert [plan.field_type for plan in plans] == ["basic.name"]
