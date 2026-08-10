# 架构说明

```text
Electron Desktop
  ├─ 管理服务地址、资料和工作流状态
  └─ 启停 Windows Client
          ├─ Playwright 扫描招聘表单
          ├─ 本地确定性规则处理已知安全字段
          ├─ 请求 FastAPI 识别未知字段语义
          ├─ 等待用户确认
          └─ 填写并验证 DOM 值（不提交）

FastAPI Server
  ├─ Qwen 字段语义分析
  ├─ ResumeMatcher 匹配个人知识库
  ├─ Profile API 热加载资料
  └─ Profile Manager Web UI
```

## 关键原则

1. 模型负责语义分类，不负责捏造个人事实。
2. 已确认且确定的字段优先走客户端快速通道。
3. 浏览器定位器保留 ID、name、label、placeholder、CSS 和 XPath 多级回退。
4. 重复教育、项目和经历使用实例索引保持资料与页面行一一对应。
5. 执行完成不等于提交完成，提交权始终属于用户。

