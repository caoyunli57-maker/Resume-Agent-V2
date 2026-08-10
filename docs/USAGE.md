# RM-V2 详细使用手册（Windows）

本手册适用于第一次使用 RM-V2 的用户。示例命令均在 PowerShell 中运行。

## 1. 使用前准备

需要准备：

- Windows 10 或 Windows 11；
- 已安装 Google Chrome；
- 已安装当前受支持的 Node.js LTS（安装包会同时安装 npm）；
- 一个可用的 DeepSeek API Key；
- 项目目录 `D:\RM-V2`；
- 一个放在项目外部的私人资料目录。

先打开 PowerShell，检查 Node.js 和 npm：

```powershell
node --version
npm --version
```

两条命令都应输出版本号。如果提示“无法识别”，请先安装 Node.js，然后关闭并重新打开 PowerShell。

DeepSeek API Key 需要在 [DeepSeek 开放平台](https://platform.deepseek.com/)创建；接口用法可参考[官方 API 文档](https://api-docs.deepseek.com/api/deepseek-api)。API 调用可能按 token 计费，是否需要充值以及当前价格应以[官方价格页](https://api-docs.deepseek.com/quick_start/pricing/)为准。Key 相当于密码，不要发给他人、不要放进截图，也不要提交到 GitHub。

## 2. 安装项目依赖

第一次运行时执行：

```powershell
cd D:\RM-V2\client
npm ci
```

`npm ci` 会按照锁定文件安装依赖。以后普通启动不需要每次都执行；只有刚复制项目、依赖目录被删除或依赖更新后才需要重新执行。

## 3. 建立私人资料目录

真实个人资料不要直接写入 `D:\RM-V2`。先创建仓库外目录，再复制项目提供的虚构模板：

```powershell
New-Item -ItemType Directory -Force D:\Resume-Agent-Private\profile
Copy-Item D:\RM-V2\server\knowledge\examples\profile\*.json D:\Resume-Agent-Private\profile\
```

资料目录应包含：

```text
D:\Resume-Agent-Private\profile\
├── basic.json          姓名、电话、邮箱、身份、求职意向和利益关系声明
├── education.json      教育经历，可有多条
├── projects.json       项目经历，可有多条
├── experience.json     实习或工作经历，可有多条
├── skills.json         技能
├── certificates.json   证书和获奖
├── research.json       论文、专利和研究方向
└── preferences.json    期望职位、地点、行业和薪资
```

用记事本或 VS Code 打开这些 JSON 文件，把虚构内容替换成自己的真实资料。例如：

```powershell
notepad D:\Resume-Agent-Private\profile\basic.json
```

### basic.json 的重点字段

```json
{
  "name": "你的姓名",
  "gender": "男",
  "phone": "你的手机号",
  "phone_type": "手机",
  "email": "你的邮箱",
  "identity_document_type": "居民身份证",
  "identity_document_number": "你的证件号码",
  "native_place": "你的籍贯",
  "ethnicity": "你的民族",
  "political_status": "你的政治面貌",
  "graduation_date": "2026-06",
  "latest_graduate_school_type": "普通院校",
  "hobbies": "阅读、跑步",
  "self_evaluation": "真实、简洁的自我评价",
  "languages": "英语",
  "job_intention": "软件工程师",
  "expected_monthly_salary": "面议",
  "expected_annual_salary": "面议",
  "declarations": {
    "has_relatives_or_close_contacts_at_employer": false,
    "has_other_full_or_part_time_job": false,
    "has_investment_or_profit_entity": false,
    "has_relatives_or_close_contacts_at_competitor_or_customer": false,
    "has_conflict_of_interest": false
  }
}
```

`declarations` 中的五个 `false` 表示不存在对应关系或行为。只有在事实确实如此时才保留；如果实际情况变化，必须据实修改。

### education.json 的写法

`education` 是数组，一对 `{}` 表示一段教育经历。要填硕士和本科，就保留两项，并按时间从近到远排列：

```json
{
  "education": [
    {
      "city": "学校所在城市",
      "school": "学校名称",
      "college": "学院名称",
      "major": "专业名称",
      "degree": "硕士",
      "education_level": "硕士研究生",
      "study_mode": "全日制",
      "major_category": "计算机类",
      "start": "2023.09",
      "end": "2026.06",
      "description": "可选的教育经历说明"
    }
  ]
}
```

### projects.json 和 experience.json

项目经历放在 `projects` 数组中，实习或工作经历放在 `experience` 数组中。每一项的名称、职务、起止时间和描述都要填写完整：

```json
{
  "projects": [
    {
      "id": "project_1",
      "name": "项目名称",
      "role": "项目职务",
      "start": "2025.01",
      "end": "2025.06",
      "tech_stack": ["TypeScript", "Playwright"],
      "description": "项目描述",
      "achievements": "项目成果",
      "responsibilities": ["职责一", "职责二"]
    }
  ]
}
```

```json
{
  "experience": [
    {
      "company": "单位名称",
      "position": "实习岗位",
      "department": "部门名称",
      "start": "2025.01",
      "end": "2025.03",
      "description": "真实的工作内容与成果"
    }
  ]
}
```

编辑 JSON 时注意：

- 字符串必须使用英文双引号；
- 同级字段之间要有英文逗号，最后一个字段后不要多写逗号；
- 日期建议统一使用 `YYYY.MM`，例如 `2026.06`；
- 没有某类经历时，可把对应数组写成空数组，例如 `{"experience":[]}`；
- 保存为 UTF-8 编码；
- 不要把真实资料复制回 `server\knowledge\examples\profile`。

## 4. 配置 DeepSeek 和本地目录

进入客户端并从模板创建 `.env`：

```powershell
cd D:\RM-V2\client
Copy-Item .env.example .env
notepad .env
```

至少检查以下内容：

```dotenv
RESUME_AGENT_LLM_PROVIDER=deepseek
DEEPSEEK_API_KEY=替换成你自己的真实Key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
DEEPSEEK_TIMEOUT_MS=60000
DEEPSEEK_MAX_TOKENS=2048

RESUME_AGENT_PROFILE_DIR=D:\Resume-Agent-Private\profile
RESUME_AGENT_BROWSER_DATA_DIR=D:\Resume-Agent-Private\browser-data
RESUME_AGENT_DEBUG_DIR=D:\Resume-Agent-Private\debug
```

各项作用：

- `RESUME_AGENT_LLM_PROVIDER`：V2 使用 `deepseek`；切换旧服务器时才改为 `legacy-server`。
- `DEEPSEEK_API_KEY`：自己的 DeepSeek Key，不要加中文书名号或引号。
- `DEEPSEEK_BASE_URL`：DeepSeek 官方 API 根地址，通常无需修改。
- `DEEPSEEK_MODEL`：用于判断未知字段类型的模型。
- `DEEPSEEK_TIMEOUT_MS`：单次请求最长等待时间，单位毫秒。
- `DEEPSEEK_MAX_TOKENS`：模型单次响应上限。
- `RESUME_AGENT_PROFILE_DIR`：第 3 步创建的真实资料目录。
- `RESUME_AGENT_BROWSER_DATA_DIR`：专用 Chrome 的登录态目录，与日常 Chrome 隔离。
- `RESUME_AGENT_DEBUG_DIR`：扫描结果和填写报告目录，可能含招聘页面字段信息，不要公开上传。

`.env` 已被 Git 忽略。即便如此，公开项目前仍应检查它没有进入 Git 暂存区。

## 5. 运行环境检查

每次修改 `.env` 或资料目录后，先运行：

```powershell
cd D:\RM-V2\client
npm run doctor
```

检查项应全部显示正常，包括 Provider、API Key、Model、Profile Directory 和 Chrome Data Directory。常见失败原因：

- API Key 仍是模板中的 `replace_with_your_own_key`；
- `RESUME_AGENT_PROFILE_DIR` 写错或目录不存在；
- `.env` 不在 `D:\RM-V2\client`；
- JSON 文件被误保存成 `.json.txt`。

`doctor` 只检查配置，不会显示完整 Key，也不会发送真实 DeepSeek 请求。

## 6. 从桌面 UI 启动并填写表单（推荐）

双击桌面的 `RM-V2（DeepSeek UI）`。工作台会显示 DeepSeek 配置、个人资料、填写助手和本次 tokens 四个状态卡片。

1. 点击“启动 V2 助手”，等待专用 Chrome 打开。
2. 在 Chrome 中登录招聘网站并进入具体表单区域。
3. 回到工作台点击“扫描并自动填写当前页面”。
4. 系统会扫描、规划、按资料条数新增经历栏、填写并验证。
5. 在 Chrome 检查结果，再由你手动保存、进入下一步或最终提交。

“教育经历”“实习经历”“项目经历”页面中的资料顺序，就是招聘表单填写顺序。工作台的 Tokens 使用计量会显示本次输入、输出、合计、请求次数和跨启动累计值；完全由本地规则处理的页面可能显示 0，这是正常现象。

设置页面可以打开 `.env` 或选择 V2 Client 目录。窗口下方仍保留自动滚动的运行日志，便于诊断跳过和填写失败。

## 7. 使用 CLI（开发与诊断）

启动：

```powershell
cd D:\RM-V2\client
npm run dev
```

程序会打开一个由 RM-V2 管理的专用 Chrome 窗口。之后按顺序操作：

1. 在这个专用 Chrome 中打开目标企业招聘网站。
2. 手动登录。首次登录产生的 Cookie 会保存在私人 `browser-data` 目录。
3. 手动进入具体的个人信息、教育经历、实习经历或项目经历表单页面。
4. 确认页面已经渲染完成，回到 PowerShell。
5. 输入 `scan` 并按 Enter。
6. 等待扫描、字段规划、自动填写和验证结束。
7. 回到 Chrome，逐项检查填写结果。
8. 由你自己点击网站的保存、下一步或最终提交按钮。

CLI 命令：

```text
scan       扫描当前页面，并自动填写可以安全解析的字段
help       显示命令帮助
quit       关闭专用浏览器并退出
```

还可以使用缩写 `s`、`h`、`q`。如果扫描过程中检测到登录页，终端会提示登录完成后按 Enter；此时完成登录后直接按 Enter 或输入 `continue`。

同一页修改资料或切换表单区域后，可以再次输入 `scan`。扫描期间不要连续重复输入命令。

## 8. 第一次使用建议

第一次不要直接在最终提交页面测试。建议：

1. 确认所有示例值都已替换或删除，尤其是 `Demo Candidate`、`Example University` 等虚构数据。
2. 先选择一个允许保存草稿的招聘表单。
3. 只扫描一个区域，例如“个人信息”或“教育经历”。
4. 检查文本框、下拉框、单选框、日期和重复经历是否正确。
5. 检查终端最后的 verified、skipped 和 failed 数量。
6. 发现错误时先不要提交，保留 `debug` 目录中的报告用于定位。

程序取消了填写前的二次确认，以缩短等待时间，但没有取消最终人工审核和提交边界。

## 9. 如何判断是否调用了 DeepSeek

常见字段优先由本地规则识别，因此有些页面即使成功填写，也可能完全没有 API 调用。只有无法本地识别的字段才会请求 DeepSeek。

终端日志会显示字段数量、规划阶段、网络耗时和填写结果。DeepSeek 请求只包含页面字段的标签、placeholder、控件类型、section、group 和是否必填等元数据，不包含本地资料中的姓名、电话、邮箱、证件号码、学校或项目内容。

注意：网页字段标签本身也可能包含企业名称或页面上下文。使用任何云端模型前，都应接受这部分页面元数据会被发送给模型服务商。

## 10. 常见故障

### `npm` 无法运行

如果 PowerShell 的执行策略阻止 `npm.ps1`，可尝试：

```powershell
npm.cmd run doctor
npm.cmd run dev
```

### Chrome 没有启动

确认已安装 Google Chrome。若提示用户数据目录被占用，先关闭 RM-V2 打开的专用 Chrome，再重启 CLI；不要删除日常 Chrome 的用户目录。

### 扫描不到字段

- 确认当前标签页不是 `chrome://new-tab-page/`；
- 确认已经进入具体表单，而不是职位列表或简历预览页；
- 等页面加载完成后再输入 `scan`；
- 有分页区域时，先手动点击“教育经历”“实习经历”等区域再扫描；
- 如果字段在 iframe、弹窗或特殊组件内，保存 debug 报告再进行适配。

### 有字段跳过或无法填写

查看终端中的原因：`option_not_found` 表示页面下拉选项与本地值不一致；“无法定位”通常表示页面重新渲染后定位信息失效；资料值为空则不会生成填写计划。先核对本地 JSON，再重新打开对应区域并 `scan`。

### DeepSeek 请求失败

- `401`：API Key 不正确或已失效；
- `402`：账户余额不足；
- `429`：请求过于频繁，稍后重试；
- `500` 或 `503`：服务端异常或繁忙，稍后重试；
- timeout：网络不稳定，或超时时间过短，可适当增大 `DEEPSEEK_TIMEOUT_MS`。

状态码含义以 [DeepSeek 官方错误码说明](https://api-docs.deepseek.com/quick_start/error_codes/)为准。

程序遇到模型超时、非法 JSON 或不允许的字段类型时，会停止或忽略对应规划，不会凭空生成个人信息。

## 11. 停止、更新与日常使用

正常退出请在 CLI 输入：

```text
quit
```

也可以按 `Ctrl+C` 强制停止，但建议优先使用 `quit`，让浏览器正常关闭。

日常使用通常只有四步：

```powershell
cd D:\RM-V2\client
npm run doctor
npm run dev
```

然后在专用 Chrome 中进入表单，在 CLI 输入 `scan`。

以后通过 Git 更新代码时，不要覆盖 `D:\Resume-Agent-Private`。更新后如 `package-lock.json` 有变化，在 `client` 目录重新执行 `npm ci`，再运行 `npm run doctor`。

## 12. 切回旧 Linux/Qwen 服务（可选）

仅在确实要使用 V1 后端时修改 `.env`：

```dotenv
RESUME_AGENT_LLM_PROVIDER=legacy-server
AGENT_SERVER_URL=http://你的服务器地址:8001
```

这种模式的网络传输与隐私边界不同于 DeepSeek V2，应按旧服务的部署方式另行检查。普通 V2 用户无需启动 `D:\RM-V2\server`。

## 13. 当前限制

- V2 以独立桌面 UI 为推荐入口，CLI 保留用于开发和诊断。
- 不同企业的表单组件差异很大，首次遇到新网站仍可能需要新增适配规则。
- 云端模型只能辅助识别未知字段，不能代替用户核实资料真实性。
- 当前测试覆盖了本地规则、AI 回退、敏感值隔离和填写执行，但使用真实 Key 对真实网站的首次验证应由用户在可撤销、可检查的页面完成。
