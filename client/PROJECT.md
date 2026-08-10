# Resume-Agent Client — 项目完整说明

> **版本:** 0.3.0 / Phase 1.7  
> **日期:** 2026-08-06  
> **平台:** Windows 10 Pro (Build 19045)  
> **角色:** 智能求职自动化 Agent 的浏览器客户端

---

## 一、项目定位

Resume-Agent 是一个基于大语言模型的招聘流程辅助系统。

Resume-Agent Client 是其**浏览器自动化客户端**，运行在用户本地 Windows 机器上，负责：

1. 控制 Chrome 浏览器
2. 感知招聘网站页面结构（提取表单字段）
3. 将字段信息发送给 Linux 服务端（AI Agent）
4. 接收服务端返回的填写计划
5. 在人工确认后执行填写动作（未来阶段）

**核心原则：** AI 负责语义决策，Browser Client 负责 DOM 定位与操作。LLM 不生成 CSS Selector。

---

## 二、技术栈

| 层 | 技术 | 版本 |
|---|---|---|
| 运行时 | Node.js | v24.18.0 |
| 语言 | TypeScript | v7.0.2 |
| 开发执行器 | tsx (esbuild) | v4.23.7 |
| 浏览器自动化 | Playwright | v1.62.1 |
| 浏览器 | 系统 Google Chrome (channel: "chrome") | v150.0.7871.188 |
| 包管理 | npm | 11.16.0 |
| 模块系统 | ESM ("type": "module") | — |

---

## 三、项目结构

```
resume-agent-client/
│
├── package.json                    # 项目元信息 + scripts
├── tsconfig.json                   # TypeScript 编译配置 (strict + ES2022)
├── .gitignore                      # 排除 node_modules / dist / browser-data / debug
├── PROJECT.md                      # 本文件
│
├── src/
│   │
│   ├── main.ts                     # ★ 入口 — 交互式命令循环
│   │
│   ├── workflow.ts                 # ★ 管线编排 — Scanner → Server → 确认
│   │
│   ├── config/
│   │   └── config.ts               # 集中配置 (浏览器参数、服务端地址、路径)
│   │
│   ├── browser/
│   │   ├── browser-manager.ts      # Chrome 生命周期管理
│   │   ├── page-parser.ts          # 扫描调度 + TypeScript 类型定义
│   │   └── extract-form-elements.js # 浏览器端 DOM 提取脚本 (纯 JS)
│   │
│   └── api/
│       └── server-client.ts        # HTTP 客户端 (POST /generate-fill-plan)
│
├── browser-data/                   # (运行时生成) Chrome 持久化 Profile
└── debug/                          # (运行时生成) 扫描结果 JSON
```

---

## 四、文件职责详解

### 4.1 `src/main.ts` — 入口

```
用户交互 → 命令解析 → doScan() → workflow
```

**命令:**

| 命令 | 功能 |
|---|---|
| `scan` / `s` | 扫描当前页面 → 打印字段 → 保存 JSON → 进入 workflow |
| `help` / `h` | 显示帮助 |
| `quit` / `exit` / `q` | 关闭浏览器并退出 |

**流程:**

1. 设置 UTF-8 终端编码（`chcp 65001`）
2. `launchBrowser()` — 启动系统 Chrome + persistent context
3. 用户手动导航到招聘网站简历编辑页面
4. 用户输入 `scan`
5. `doScan()` → 获取活跃页面 → `parsePage(page)` → 打印报告 → 保存 JSON → `runSafeFillWorkflow(page, result)`
6. 回到 prompt，可反复 scan

### 4.2 `src/browser/browser-manager.ts` — 浏览器管理器

**关键设计决策:**

使用 Playwright `chromium.launchPersistentContext()` + `channel: "chrome"`：

```
chromium.launchPersistentContext(
  "browser-data/",        // 独立 Profile 目录
  {
    channel: "chrome",    // 系统 Google Chrome (非 Playwright bundled Chromium)
    headless: false,      // 可见模式，方便人工登录
  }
)
```

**为什么不用 Playwright bundled Chromium？**
- 系统 Chrome 更接近真实用户环境
- 减少网站反自动化检测
- 用户已有的 Chrome 账号/配置不受影响（完全隔离的 Profile）

**为什么用 persistent context？**
- Cookie / localStorage / Session 写入磁盘
- 用户手动登录后，关闭浏览器重新打开时登录状态保留
- 不需要每次都重新登录招聘网站

**导出函数:**

| 函数 | 职责 |
|---|---|
| `launchBrowser()` | 启动 Chrome，幂等（重复调用复用已有实例） |
| `openPage(url)` | 创建新页面并导航 |
| `getActivePage()` | 获取最后活跃的页面 |
| `closeBrowser()` | 关闭浏览器和所有页面 |
| `isBrowserAlive()` | 检查浏览器上下文是否存在 |

### 4.3 `src/browser/extract-form-elements.js` — DOM 提取脚本

**架构原因:**

此文件是**纯 JavaScript**，作为**字符串**通过 `page.evaluate(scriptString)` 注入浏览器执行。

**为什么不是 TypeScript？**
TypeScript 函数经 tsx/esbuild 编译后会注入 `__name` 等辅助调用，浏览器上下文中不存在这些引用，导致 `ReferenceError: __name is not defined`。纯 JS 文件通过 `readFileSync` 读取 → 字符串 → 浏览器直接 eval，完全绕开编译管线。

**双路径扫描:**

```
Path A: 控件中心扫描
  ├── document.querySelectorAll("input, textarea, select")
  ├── document.querySelectorAll("button")
  └── [role="combobox"], [role="listbox"] 等自定义组件

Path B: FormItem 容器中心扫描
  ├── .el-form-item       (Element Plus)
  ├── .ant-form-item      (Ant Design)
  ├── .arco-form-item     (Arco Design)
  ├── .form-item, .form-group, .form-row  (通用)
  ├── .ww-form-item       (微网/wecruit)
  └── [class*="form-item"], [class*="item-box"] 等语义化模式
```

**Label 推断 —— 9 层策略:**

| 优先级 | 策略 | 示例 |
|---|---|---|
| 1 | `<label for="id">` | 标准 HTML |
| 2 | 祖先 `<label>` | 隐式 label |
| 3 | `aria-labelledby` | ARIA 指向 |
| 4 | `aria-label` | ARIA 直接标注 |
| 5 | 前一个兄弟 `<label>` | 相邻 label |
| 6 | UI 框架 label | `.el-form-item__label` / `.ant-form-item-label` |
| 7 | `placeholder` | 弱 label |
| 8 | `title` | hover 提示 |
| 9 | `nearbyText` | 父容器内文本片段 |

**controlHint 推断:**

```
readonly + placeholder含"选择" → date_picker
readonly + placeholder含"毕业" → month_picker
role="combobox"              → combobox
class含 el-select/ant-select  → combobox
placeholder含"请选择"         → dropdown
type="radio"                 → radio
type="checkbox"              → checkbox
select标签                    → select
textarea标签                  → textarea
其他                          → text
```

**Section 检测:**

从元素祖先向上遍历 12 层，搜索 `card` / `panel` / `collapse` / `section` / `block` 容器，提取标题元素（`.card-title` / `.panel-heading` / `h1-h6` 等）。

### 4.4 `src/browser/page-parser.ts` — 扫描调度 + 类型

**职责:**

1. 定义所有 TypeScript 类型（FieldCandidate、PageScanResult 等）
2. 读取 `extract-form-elements.js` 为字符串
3. 对每个 Playwright Frame 注入脚本并收集结果
4. 分配 `elementId`（field-1, field-2...）
5. 构建 `locatorMap`
6. 标注 Group Context

**核心类型:**

```typescript
interface FieldCandidate {
  elementId: string;           // "field-17"
  tag: string;                 // "input"
  type: string;                // "text"
  label: string | null;        // "姓名"
  placeholder: string | null;  // "请输入姓名"
  name: string | null;
  id: string | null;
  ariaLabel: string | null;
  role: string | null;
  required: boolean;
  visible: boolean;
  disabled: boolean;
  readonly: boolean;
  nearbyText: string | null;
  options: SelectOption[] | null;
  controlHint: ControlHint;    // "text" | "date_picker" | "combobox" | ...
  locator: LocatorInfo;        // 多策略定位器 (id/name/css/xpath/label...)
  frame: FrameInfo;            // 所属 Frame
  section: SectionContext;     // 所属区域 ("教育经历")
  group: GroupContext;         // 重复组 (#1 / #2)
  formItem: FormItemInfo | null;
}

interface PageScanResult {
  timestamp: string;
  page: { url: string; title: string };
  frames: FrameSummary[];
  formFields: FieldCandidate[];   // 表单字段 (不含 button)
  buttons: FieldCandidate[];      // 按钮 (单独数组)
  missingFields: MissingField[];  // 有 FormItem 但无控件的遗漏项
  totalFormItemCount: number;     // 发现的 FormItem 总数
  locatorMap: Record<string, LocatorInfo>;  // elementId → Locator
}
```

**Locator 填充优先级（供后续 FillExecutor 使用）:**

1. `getByLabel(text)` — 最稳定
2. `getByRole(role, { name })`
3. `getByPlaceholder(text)`
4. CSS `#id`
5. CSS `[name="..."]`
6. `data-testid`
7. CSS selector
8. XPath — 最后兜底

### 4.5 `src/workflow.ts` — 管线编排

```
PageScanResult
  → server-client.generateFillPlan(result)
  → displayFillPlan(entries)
  → askConfirmation()  ← 人工确认 (y/n)
  → (未来) FillExecutor
```

**安全边界:**

- 确认前**不执行任何 DOM 写操作**
- 服务端请求失败时优雅降级，不崩溃
- 用户取消时清晰提示 "未执行任何填写动作"

### 4.6 `src/api/server-client.ts` — HTTP 客户端

```
POST http://{AGENT_SERVER_URL}/generate-fill-plan
Content-Type: application/json
Body: PageScanResult

Response:
{
  "fillPlans": [
    {
      "elementId": "field-2",
      "fieldLabel": "姓名",
      "fieldType": "basic.name",
      "suggestedValue": "张三",
      "controlHint": "text",
      "confidence": 0.95
    }
  ],
  "messages": [],
  "success": true
}
```

**配置:**

- 默认地址: `http://localhost:8001`
- 环境变量覆盖: `AGENT_SERVER_URL`
- 超时: 60 秒
- 响应校验: 运行时检查 `fillPlans` 数组结构

### 4.7 `src/config/config.ts` — 集中配置

```typescript
{
  browser: {
    channel: "chrome",
    userDataDir: "browser-data/",
    headless: false,
    args: ["--disable-infobars"],
    timeout: 30_000,
    viewport: { width: 1280, height: 900 },
  },
  debug: {
    outputDir: "debug/",
  },
  server: {
    baseUrl: process.env.AGENT_SERVER_URL ?? "http://localhost:8001",
    timeout: 60_000,
  },
}
```

---

## 五、完整调用链

```
用户输入 "scan"
  │
  ▼
main.ts:123
  doScan()
  │
  ├─ browser-manager.ts    getActivePage()
  ├─ page-parser.ts        parsePage(page)
  │   ├─ page.frames()     枚举所有 Frame
  │   ├─ frame.evaluate()  注入 extract-form-elements.js
  │   │   ├─ Path A: scanControls()
  │   │   ├─ Path B: scanFormItems()
  │   │   ├─ findSectionTitle()  每个字段检测 section
  │   │   └─ return { formFields, buttons, missingFields, ... }
  │   ├─ 分配 elementId (field-1, field-2...)
  │   ├─ 构建 locatorMap
  │   └─ 返回 PageScanResult
  │
  ├─ 终端打印: 摘要、遗漏、字段列表、Section 分布、Group
  │
  ├─ writeFileSync("debug/page-fields-{ts}.json")
  │
  └─ workflow.ts           runSafeFillWorkflow(page, result)
      │
      ├─ server-client.ts  generateFillPlan(result)
      │   └─ fetch(POST /generate-fill-plan, body: PageScanResult)
      │
      ├─ displayFillPlan(entries)
      │   打印每条: 字段 / 类型 / 值 / 置信度
      │
      └─ askConfirmation()
          用户输入 y → 确认通过（填写执行留待下阶段）
          用户输入 n → 取消
```

---

## 六、当前阶段状态

| 阶段 | 内容 | 状态 |
|---|---|---|
| Phase 1.0 | 项目初始化、基础浏览器控制 | ✅ |
| Phase 1.5 | FieldCandidate 类型、label 推断、iframe 支持、交互式 scan | ✅ |
| Phase 1.6 | FormItem 扫描、Section Context、controlHint、遗漏字段检测 | ✅ |
| Phase 1.7 | workflow 管线、server-client HTTP、FillPlan 展示、人工确认 | ✅ |
| Phase 2.0 | FillExecutor 自动填写引擎 | 🔜 |
| Phase 2.x | 服务端 AI Agent 联调 | 🔜 |

**已完成的能力清单:**

- ✅ 系统 Chrome 启动 (channel: "chrome")
- ✅ Persistent profile 隔离 (browser-data/)
- ✅ 双路径扫描 (控件中心 + FormItem 容器中心)
- ✅ 9 层 label 推断
- ✅ Element Plus / Ant Design / Arco Design 识别
- ✅ Combobox / Dropdown / Date Picker 检测
- ✅ formFields 与 buttons 分离
- ✅ 多 Frame 枚举与注入
- ✅ 稳定 elementId 生成
- ✅ locatorMap 双向查找
- ✅ CSS + XPath 双定位器
- ✅ Section Context (区域归属)
- ✅ Group Context (重复区块检测)
- ✅ controlHint (13 种控件类型推断)
- ✅ 遗漏字段检测报告
- ✅ 交互式 scan/help/quit 命令
- ✅ debug JSON 自动保存
- ✅ HTTP POST 到 Agent Server
- ✅ FillPlan 终端展示
- ✅ 人工确认机制 (y/n)
- ✅ UTF-8 终端编码

**不做的:**

- ❌ 自动填写（下阶段）
- ❌ 自动登录
- ❌ 自动点击提交
- ❌ 绕过验证码
- ❌ Shadow DOM 穿透（下阶段）
- ❌ 服务端 AI Agent 逻辑

---

## 七、运行方式

### 环境要求

- Windows 10/11
- Google Chrome 已安装
- Node.js ≥ 18

### 启动

```powershell
cd D:\Re-me\Resume-Agent\client
npx tsx src/main.ts
```

### 使用流程

1. 终端显示 "resume-agent>" prompt
2. 在 Chrome 中手动导航到招聘网站 → 登录 → 进入简历编辑页面
3. 回到终端输入 `scan`
4. 查看字段列表、遗漏报告、Section 分布
5. 等待服务端返回 FillPlan
6. 确认或取消

### 环境变量

```powershell
# 指定 Agent Server 地址（默认 localhost:8001）
$env:AGENT_SERVER_URL = "http://192.168.1.100:8001"

# 日志级别
$env:LOG_LEVEL = "debug"
```

### npm scripts

```bash
npm run dev      # npx tsx src/main.ts
npm run build    # npx tsc
npm start        # node dist/main.js
```

---

## 八、类型系统全景图

```
LocatorInfo         — 多策略定位器 (id/name/css/xpath/label/ariaLabel...)
  │
FrameInfo           — iframe 归属 (isInFrame / frameUrl / frameName / frameIndex)
  │
SectionContext      — 区域归属 (title: "教育经历" / index: 0)
  │
GroupContext        — 重复组 (groupId / groupIndex / groupTotal)
  │
SelectOption        — select 选项 (value / text)
  │
FormItemInfo        — FormItem 容器信息 (label / required / controlDetected...)
  │
ControlHint         — 控件类型推断 (text|combobox|date_picker|...|unknown)
  │
  └──► FieldCandidate   — 单个字段完整描述
          │
          ├──► PageScanResult  — 整页扫描结果
          │      ├── formFields: FieldCandidate[]
          │      ├── buttons: FieldCandidate[]
          │      ├── missingFields: MissingField[]
          │      ├── frames: FrameSummary[]
          │      └── locatorMap: Record<elementId, LocatorInfo>
          │
          └──► FillPlanEntry    — 服务端返回的单条填写计划
                 └──► FillPlanResponse  — fillPlans: FillPlanEntry[]
```

---

## 九、关键设计决策记录

| 决策 | 理由 |
|---|---|
| Node.js 而非 Python | Node.js 已安装，Playwright 是 JS-first 项目，零额外依赖 |
| `channel: "chrome"` 而非 bundled Chromium | 真实用户环境，反自动化检测 |
| persistent context 而非普通 launch | 登录状态持久化，不需要反复登录 |
| 独立 `browser-data/` 而非日常 Chrome Profile | 隔离污染，避免锁文件冲突 |
| 纯 JS 提取脚本 (字符串注入) | 绕过 tsx/esbuild 的 `__name` 注入，避免浏览器报错 |
| elementId 机制 (field-1...) | AI 不直接生成 CSS Selector，客户端负责定位 |
| Section 在浏览器端检测 | 减少 Node.js ↔ 浏览器往返，一次性完成所有分析 |
| `page-parser.ts` 作为调度层 | 类型定义 + Frame 遍历 + 结果组装，浏览器端只管提取 |
| HTTP 而非 WebSocket | 请求-响应模式适合当前"扫描→匹配→确认"的交互 |

---

## 十、已知限制

| 限制 | 影响 | 计划 |
|---|---|---|
| 不支持 Shadow DOM | 部分现代招聘网站使用 Shadow DOM 封装组件 | Phase 2.x |
| 不支持 Canvas 渲染表单 | 极少见，但存在 | 暂无 |
| `button` 选择器精度不足 | 多按钮页面可能无法唯一定位 | Phase 2.0 |
| 跨域 iframe 可能受限 | 部分 CDP 安全策略限制 | 需真实验证 |
| 动态懒加载字段 | 需滚动触发渲染，当前 scan 不自动滚动 | 用户手动滚动后 scan |
| Windows Terminal 中文渲染 | 后台管道输出乱码（直接终端运行无此问题） | 已用 chcp 65001 缓解 |
