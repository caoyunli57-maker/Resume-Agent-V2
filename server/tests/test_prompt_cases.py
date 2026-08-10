from llm.prompts import build_field_analysis_prompt


CASES = [
    {"label": "姓名", "placeholder": "请输入姓名", "expected": "basic.name"},
    {"label": "手机号", "placeholder": "请输入手机号码", "expected": "basic.phone"},
    {"label": "毕业院校", "placeholder": "请输入学校名称", "expected": "education.school"},
    {"label": "专业", "placeholder": "请输入所学专业", "expected": "education.major"},
    {"label": "学历", "placeholder": "请选择学历", "expected": "education.degree"},
    {"label": "项目经历", "placeholder": "请填写项目经历", "expected": "experience.project"},
    {"label": "验证码", "placeholder": "请输入图形验证码", "expected": "unknown"},
]


def test_prompt_contains_local_test_cases():
    for case in CASES:
        prompt = build_field_analysis_prompt(
            element={
                "tag": "input",
                "type": "text",
                "placeholder": case["placeholder"],
                "label": case["label"],
                "name": "",
                "id": "",
            },
            context="招聘网页表单",
        )

        assert case["label"] in prompt
        assert case["expected"] in prompt
