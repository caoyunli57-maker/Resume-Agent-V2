from api.api_server import analyze_field
from schemas.field_schema import AnalyzeFieldRequest


def test_analyze_field_returns_structured_json(monkeypatch):
    def fake_generate(prompt: str) -> str:
        assert "请输入姓名" in prompt
        return (
            '{"field_type":"basic.name","confidence":0.98,'
            '"reason":"label和placeholder均表明该字段为姓名",'
            '"requires_resume_data":true}'
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    response = analyze_field(
        AnalyzeFieldRequest(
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
    )

    assert response.field_type == "basic.name"


def test_local_field_cases_use_expected_json(monkeypatch):
    cases = [
        ("姓名", "请输入姓名", "basic.name"),
        ("手机号", "请输入手机号码", "basic.phone"),
        ("毕业院校", "请输入学校名称", "education.school"),
        ("专业", "请输入所学专业", "education.major"),
        ("学历", "请选择学历", "education.degree"),
        ("项目经历", "请填写项目经历", "experience.project"),
        ("验证码", "请输入图形验证码", "unknown"),
    ]
    expected_results = iter(field_type for _, _, field_type in cases)

    def fake_generate(prompt: str) -> str:
        field_type = next(expected_results)
        requires_resume_data = "false" if field_type == "unknown" else "true"
        return (
            '{"field_type":"'
            + field_type
            + '","confidence":0.9,"reason":"本地测试用例",'
            + '"requires_resume_data":'
            + requires_resume_data
            + "}"
        )

    monkeypatch.setattr("api.api_server.qwen_client.generate", fake_generate)

    for label, placeholder, expected in cases:
        response = analyze_field(
            AnalyzeFieldRequest(
                element={
                    "tag": "input",
                    "type": "text",
                    "placeholder": placeholder,
                    "label": label,
                    "name": "",
                    "id": "",
                },
                context="招聘网页表单",
            )
        )
        assert response.field_type == expected
