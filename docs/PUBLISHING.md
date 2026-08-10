# GitHub 发布检查清单

本目录是可公开发布的脱敏副本。真实简历、个人资料、投递记录、浏览器数据、模型文件和运行日志不得复制回本目录。

## 发布前检查

1. 确认 `git status` 中没有 `.env`、真实资料 JSON、日志、报告、模型或浏览器 Profile。
2. 检查待提交文件：`git diff --cached --name-only`。
3. 搜索手机号、邮箱、身份证号、API Key、私钥头和开发机绝对路径。
4. 使用虚构的 `server/knowledge/examples/` 运行测试。
5. 仅提交源代码、测试、文档、环境变量模板和锁文件。

## 首次推送

在 GitHub 新建一个空仓库，不要自动生成 README、许可证或 `.gitignore`，然后在本目录执行：

```powershell
git init
git add .
git status
git commit -m "Initial sanitized release"
git branch -M main
git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPOSITORY.git
git push -u origin main
```

执行 `git add .` 后必须先查看 `git status`，确认没有私人文件再提交。若使用 SSH，将远端地址替换成 GitHub 提供的 SSH 地址。

## 私有资料的正确位置

将真实资料放在仓库之外，并通过环境变量指定：

```powershell
$env:RESUME_AGENT_KNOWLEDGE_DIR = "D:\Resume-Agent-Private\knowledge"
```

服务器模型路径、私有知识库路径和运行环境差异只写入本机 `.env` 或部署系统的 Secret，不要提交 `.env`。
