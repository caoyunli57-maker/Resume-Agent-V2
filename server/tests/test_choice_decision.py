from api.api_server import decide_choice_options
from schemas.choice_decision_schema import ChoiceDecisionRequest, ChoiceOption


def test_choice_decision_only_accepts_observed_option(monkeypatch):
    def fake_generate(prompt: str) -> str:
        assert "中国大陆手机" in prompt
        return (
            '[{"elementId":"field-phone-type","action":"select_option",'
            '"optionId":"option-0","confidence":0.99,"reason":"资料对应大陆号码"}]'
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)
    monkeypatch.setattr(
        "api.api_server.resume_matcher.match",
        lambda *_args, **_kwargs: {"field_type": "basic.phone_type", "value": "手机"},
    )
    decisions = decide_choice_options([
        ChoiceDecisionRequest(
            elementId="field-phone-type",
            field="请选择手机号类型",
            field_type="basic.phone_type",
            options=[
                ChoiceOption(optionId="option-0", text="中国大陆手机"),
                ChoiceOption(optionId="option-1", text="海外手机"),
            ],
        )
    ])

    assert decisions[0].action == "select_option", decisions[0]
    assert decisions[0].optionId == "option-0"


def test_choice_decision_rejects_unobserved_option(monkeypatch):
    monkeypatch.setattr(
        "api.api_server.qwen_client.generate",
        lambda _prompt: '[{"elementId":"field-id-type","action":"select_option",'
        '"optionId":"invented","confidence":1.0,"reason":"bad"}]',
    )
    monkeypatch.setattr(
        "api.api_server.resume_matcher.match",
        lambda *_args, **_kwargs: {"field_type": "basic.identity_document_type", "value": "身份证"},
    )
    decisions = decide_choice_options([
        ChoiceDecisionRequest(
            elementId="field-id-type",
            field="证件类型",
            field_type="basic.identity_document_type",
            options=[ChoiceOption(optionId="option-0", text="居民身份证")],
        )
    ])

    assert decisions[0].action == "skip"
    assert decisions[0].reason == "model_returned_unobserved_option"


def test_choice_decision_uses_phone_number_for_region_branch(monkeypatch):
    monkeypatch.setattr(
        "api.api_server.qwen_client.generate",
        lambda _prompt: "[]",
    )

    calls = []

    def match(field_type, *_args, **_kwargs):
        calls.append(field_type)
        if field_type == "basic.phone_type":
            return {"field_type": field_type, "value": "手机"}
        if field_type == "basic.phone":
            return {"field_type": field_type, "value": "10000000000"}
        return {"field_type": "unknown", "value": None}

    monkeypatch.setattr("api.api_server.resume_matcher.match", match)
    decisions = decide_choice_options([
        ChoiceDecisionRequest(
            elementId="field-phone-region",
            field="手机号类型",
            field_type="basic.phone_type",
            options=[
                ChoiceOption(optionId="option-0", text="中国大陆"),
                ChoiceOption(optionId="option-1", text="国外"),
            ],
        )
    ])

    assert decisions[0].action == "select_option", (decisions[0], calls)
    assert decisions[0].optionId == "option-0", decisions[0]
    assert decisions[0].reason == "profile_phone_region", decisions[0]
