# Antigravity 额度看板接入指南（Cloudflare Pages + WSL）

本功能采用 **本地原生采集 + 推送到 Cloudflare KV + 多端安全查看** 架构：
- 云端不存储任何 Google / Antigravity 账号凭证或邮箱等 PII。
- 网页端采用 30 天免密 `HttpOnly` 会话 Cookie（搭配 CSRF 校验与速率限制）。
- 历史记录自动滚动保留最近 **7 天**，更早记录在每次同步时自动清理。

---

## 第一步：配置 Cloudflare Pages 环境变量

在 Cloudflare Dashboard -> 你的 Pages 项目 -> **Settings -> Environment variables**（Production & Preview）中配置：

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | 已有 | 导航站管理员密码，默认同时作为 `/quota` 查看密码 |
| `QUOTA_VIEW_PASSWORD` | 可选 | 如希望额度页密码独立于导航站管理密码，配置此项即可覆盖 |
| `QUOTA_PUSH_TOKEN` | **必填** | 本机脚本上报专用密钥，建议用 `openssl rand -hex 32` 生成 |
| `QUOTA_JWT_SECRET` | 可选 | 独立的 JWT 签名密钥（不填时从查看密码派生） |

> 本地开发调试时，可将上述变量写入项目根目录的 `.dev.vars`（已在 `.gitignore` 忽略，切勿提交到仓库）。

---

## 第二步：在 WSL 中写入本机同步配置

建议将配置存放在独立文件（避免非交互式 shell 读不到 `~/.bashrc` 的环境变量）：

```bash
mkdir -p ~/.config/antigravity-quota-sync
cat <<'EOF' > ~/.config/antigravity-quota-sync/config.env
QUOTA_ENDPOINT="https://你的导航站域名/api/quota"
QUOTA_PUSH_TOKEN="与 Cloudflare 一致的随机密钥"
QUOTA_SOURCE="wsl-pc"
QUOTA_ACCOUNT_LABEL="主账号"
# 多账号时可选显式指定 ID（不填时会自动按本地邮箱哈希隔离，不上传原始邮箱）
# QUOTA_ACCOUNT_ID="work"
EOF
chmod 600 ~/.config/antigravity-quota-sync/config.env
```

---

## 第三步：配置 Antigravity CLI `statusLine` 自动同步

编辑 `~/.gemini/antigravity-cli/settings.json`，加入 `statusLine` 配置（将路径替换为本仓库在 WSL 中的绝对路径）：

```json
{
  "statusLine": {
    "type": "command",
    "command": "node /home/cookie/demo/navs-page/scripts/antigravity-statusline-sync.mjs",
    "stack_with_default": true
  }
}
```

工作原理：
1. 每次在 WSL 中使用 `agy` CLI 时，官方会自动将实时状态 JSON（包含 `quota` 桶与 `plan_tier`）喂给该脚本的 `stdin`。
2. 脚本在本地**立即剥离 `email`、路径、对话标题等隐私字段**，仅提取额度信息。
3. 当额度发生变化或距上次推送满 5 分钟时，脚本会以**后台脱离进程**异步上报，主脚本在 ~20ms 内退出，绝不阻塞终端，且 `stack_with_default: true` 会完整保留官方默认状态栏。

---

## 第四步：验证上报与查看页面

先用内置测试命令发送一条示例快照验证链路：

```bash
node /home/cookie/demo/navs-page/scripts/push-quota.mjs --test
```

终端打印 `Synced quota (...)` 后，在手机或桌面浏览器打开 `https://你的导航站域名/quota`，输入查看密码即可看到实时双限额看板与 7 天趋势图（当前设备 30 天内免再次登录）。
