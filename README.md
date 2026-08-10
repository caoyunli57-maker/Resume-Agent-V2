# RM-V2

RM-V2 是 Resume-Agent 的 DeepSeek API 桌面版本。它不要求用户准备 Linux、独立显卡、本地大模型或 Python 推理服务，只需要 Windows、Google Chrome、Node.js、DeepSeek API Key 和一份保存在本机的个人资料。

## 工作方式

```text
招聘表单 → 本地规则识别常见字段 ─┐
                                 ├→ 本地读取对应资料 → 浏览器填写并验证
未知字段 → DeepSeek 只判断字段类型 ┘
```

- 姓名、电话、邮箱、学校、项目描述等真实值只从本地资料目录读取。
- 常见字段直接由本地规则识别，不产生 DeepSeek API 调用。
- 只有本地规则无法识别的字段，才把字段标签、控件类型等页面元数据交给 DeepSeek。
- DeepSeek 返回的是字段类型，不负责生成用户的真实资料值。
- 程序不会自动点击最终的“保存”“下一步”或“提交申请”，提交前必须由用户检查。

## 从零开始

完整步骤请阅读：[详细使用手册](docs/USAGE.md)。第一次使用不要只复制几条命令，至少完成手册中的“准备个人资料”和“首次安全测试”。

已经配置完成后，推荐直接双击桌面的 `RM-V2（DeepSeek UI）`。桌面端提供：

- 启动、扫描、停止和实时工作状态；
- 个人、教育、实习、项目与合规资料管理；
- 按本地数组条数自动新增教育、项目和实习经历栏；
- 本次输入、输出、合计、请求次数和历史累计 tokens；
- 自动跟随最新输出的终端日志。

开发或诊断时仍可使用 CLI：

```powershell
cd D:\RM-V2\client
npm run doctor
npm run dev
```

程序打开专用 Chrome 后，在其中登录招聘网站并进入具体表单页面，然后回到终端输入：

```text
scan
```

## Provider

默认使用 DeepSeek：

```dotenv
RESUME_AGENT_LLM_PROVIDER=deepseek
```

如需兼容原来的 Linux/Qwen 服务：

```dotenv
RESUME_AGENT_LLM_PROVIDER=legacy-server
AGENT_SERVER_URL=http://your-server:8001
```

架构和隐私边界见：[DeepSeek CLI 架构](docs/V2-DEEPSEEK-CLI.md)。

## 桌面包

当前 Windows portable 程序位于 `desktop/release/RM-V2.exe`。V1 与 V2 使用不同的应用名称和配置目录，可以同时保留；`server/` 仅用于兼容旧模式，DeepSeek V2 不需要启动它。

## License

MIT
