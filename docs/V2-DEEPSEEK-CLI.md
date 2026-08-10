# RM-V2 DeepSeek CLI 架构

## 目标

消除普通用户对 Linux、GPU、本地大模型和 FastAPI Server 的强制依赖，同时复用 V1 已验证的网页扫描、控件定位、重复经历、日期、下拉框、富文本、填写验证和人工提交边界。

## 数据流

1. Playwright在本地浏览器提取字段候选。
2. 本地规则识别姓名、电话、教育、项目和实习等常见字段。
3. 仅将无法识别字段的标签、placeholder、控件类型、section 和 group 发送给 DeepSeek。
4. DeepSeek返回 `elementId → fieldType` 的 JSON 映射。
5. `LocalProfileStore` 在本地读取分区资料并解析实际值。
6. FillExecutor 在浏览器中填写并验证。
7. 用户检查结果并自行保存或提交。

## 隐私边界

DeepSeek请求中禁止出现：

- 填写值和 suggestedValue
- 本地资料 JSON
- 姓名、手机号、邮箱和证件号码
- 教育、项目及实习的实际内容

测试会检查请求体不包含本地资料值。API Key 只从 `.env` 或系统环境变量读取，不写入日志和调试 JSON。

## Provider 边界

`fill-plan-service.ts` 是工作流入口：

- `deepseek` 调用 `generateDeepSeekFillPlan`
- `legacy-server` 调用 V1 `generateFillPlan`

后续可以按同一边界增加 OpenAI-compatible、Ollama 或其他云端模型 Provider。

## 失败策略

- 未配置 API Key：给出明确错误，不回退到不受控服务。
- DeepSeek超时或返回非法 JSON：停止本轮规划，不执行猜测值。
- 模型返回未允许的 fieldType：忽略该映射。
- 本地资料没有对应值：不生成填写计划。
- 下拉框找不到本地匹配项：跳过，不让模型凭空生成页面选项。
