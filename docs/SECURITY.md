# 安全与隐私

## 永远不要提交

- `.env`、Token、API Key、私钥和账号密码
- `server/knowledge/profile/` 和 `server/knowledge/resume.json`
- 浏览器用户目录 `browser-data/`
- 页面扫描 JSON、截图、日志和填写报告
- 投递记录与 checkpoint
- 简历原件、证件、成绩单和模型权重

## 发布前检查

```powershell
git status --short
git add -n .
```

同时搜索邮箱、手机号、证件号码、绝对用户目录及常见密钥名称。私有仓库也不应保存真实密钥和身份证明资料。

如果敏感数据已经提交过，仅删除当前文件不够，还需要重写 Git历史并立即轮换泄露的密钥。

## 运行时数据

通过 `RESUME_AGENT_KNOWLEDGE_DIR` 将真实资料放到仓库外。客户端浏览器资料和桌面调试文件默认保存在本机运行目录或应用数据目录，均已通过 `.gitignore` 排除。

