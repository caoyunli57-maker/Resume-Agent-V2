import json

from schemas.field_schema import FieldType


# Field vocabulary only. Prompt instructions and output contract stay unchanged.
ALLOWED_FIELD_TYPES = [field_type.value for field_type in FieldType]


def build_field_analysis_prompt(element: dict, context: str = "") -> str:
    payload = {
        "element": element,
        "context": context or "",
        "allowed_field_types": ALLOWED_FIELD_TYPES,
    }

    return (
        "你是招聘网站表单字段语义识别器。\n"
        "任务：根据网页表单元素的 label、placeholder、name、id、type、tag 和附近文本 context，"
        "判断该字段应该对应哪一种简历字段语义。\n\n"
        "规则：\n"
        "1. 只能从 allowed_field_types 中选择 field_type。\n"
        "2. 不确定、信息不足、字段含义模糊时，field_type 必须输出 unknown。\n"
        "3. 不允许根据常识凭空猜测不存在的信息。\n"
        "4. requires_resume_data 表示该字段是否需要从候选人简历中取值。\n"
        "5. 只返回严格 JSON，不要 Markdown，不要解释性前后缀。\n\n"
        "返回 JSON 格式：\n"
        "{\n"
        '  "field_type": "basic.name",\n'
        '  "confidence": 0.98,\n'
        '  "reason": "label和placeholder均表明该字段为姓名",\n'
        '  "requires_resume_data": true\n'
        "}\n\n"
        "输入：\n"
        f"{json.dumps(payload, ensure_ascii=False, indent=2)}"
    )


def build_batch_field_analysis_prompt(items: list[dict]) -> str:
    payload = {
        "items": items,
        "allowed_field_types": ALLOWED_FIELD_TYPES,
    }

    return (
        "你是招聘网站表单字段语义识别器。\n"
        "任务：一次分析输入中的全部网页表单元素。对每个元素，根据 label、placeholder、"
        "name、id、type、tag 和附近文本 context，判断对应的简历字段语义。\n\n"
        "规则：\n"
        "1. 只能从 allowed_field_types 中选择 field_type。\n"
        "2. 不确定、信息不足、字段含义模糊时，field_type 必须输出 unknown。\n"
        "3. 不允许根据常识凭空猜测不存在的信息。\n"
        "4. 每个输入 elementId 必须且只能返回一次，并保持输入顺序。\n"
        "5. 只返回严格 JSON 数组，不要 Markdown，不要解释性前后缀。\n"
        "6. 为减少输出长度，每项只返回 elementId、field_type、confidence。\n\n"
        "7. ‘证件类型/证件类别’映射 basic.identity_document_type；"
        "‘手机号类型/电话类型’映射 basic.phone_type。\n\n"
        "8. ‘证件号码/身份证号’映射 basic.identity_document_number；"
        "‘户籍/户口所在地’映射 basic.household_registration；"
        "‘国籍’映射 basic.nationality；‘籍贯’映射 basic.native_place；"
        "‘政治面貌’映射 basic.political_status；‘民族’映射 basic.ethnicity。\n\n"
        "9. ‘专业类别/专业大类/学科门类/专业方向’映射 education.major_category 或 "
        "education.subject_category（专业类别优先 education.major_category，"
        "出现‘学科门类’时用 education.subject_category）。\n\n"
        "10. ‘第一学历/第一学位’映射 basic.first_degree；"
        "‘最高学历/最高学位/最高学位学历’映射 basic.highest_degree；"
        "‘本科院校/本科学校/本科毕业院校’映射 basic.undergraduate_school。"
        "这三个是个人学历摘要字段（单选值），不要误判成某一段教育经历（education.*）。\n\n"
        "返回 JSON 数组格式：\n"
        "[\n"
        "  {\n"
        '    "elementId": "field-1",\n'
        '    "field_type": "basic.name",\n'
        '    "confidence": 0.98\n'
        "  }\n"
        "]\n\n"
        "输入：\n"
        f"{json.dumps(payload, ensure_ascii=False, indent=2)}"
    )


def build_choice_decision_prompt(items: list[dict]) -> str:
    """Choose only from the browser-observed candidate options.

    The desired values originate from the local personal knowledge base and are
    never supplied by the browser. The model must not invent an option.
    """
    payload = {"items": items}
    return (
        "你是招聘表单的受约束选项决策器。\n"
        "任务：针对每个字段，依据 desired_value（候选人资料）从 options 中选择最合适的一项。\n\n"
        "严格规则：\n"
        "1. 只能返回输入中已存在的 optionId，绝不能创造选项或改写 optionId。\n"
        "2. 信息不足、没有合适选项、或选项与资料冲突时，action 必须为 skip，optionId 为 null。\n"
        "3. 如果 options 是级联菜单的中间层（例如国家、地区、全国），应选择通向 desired_value 的合理分支；"
        "这不是最终值也可以选择。\n"
        "4. 每个 elementId 必须且只能返回一次，保持输入顺序。\n"
        "5. 只返回严格 JSON 数组，不要 Markdown。\n\n"
        "返回格式：\n"
        "[{\"elementId\":\"field-1\",\"action\":\"select_option\",\"optionId\":\"option-0\",\"confidence\":0.99,\"reason\":\"...\"}]\n\n"
        "输入：\n"
        f"{json.dumps(payload, ensure_ascii=False, indent=2)}"
    )
