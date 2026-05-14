# Environment Strategy

## 目标

把本地开发、CI、EAS 构建的配置来源统一，降低“本地能跑、线上挂掉”的风险。

## 变量分层

### App 公开变量（可打包进客户端）

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_PRIVACY_POLICY_URL`（可选，发版与商店审核强烈建议配置；设置内会显示「隐私政策」入口；注册页内「同意《隐私政策》」链接也会指向它）
- `EXPO_PUBLIC_TERMS_URL`（可选，发版与商店审核强烈建议配置；注册页内「同意《用户协议》」链接会指向它）
- `EXPO_PUBLIC_AMAP_JS_KEY`（可选，WebView 内高德地图；未设置时使用仓库内开发用兜底 key）
- `EXPO_PUBLIC_EDGE_KEEPALIVE_INTERVAL_MS`（可选，Edge Function 保活间隔毫秒，一般在 3～15 分钟内）
- `EXPO_PUBLIC_SENTRY_DSN`（可选，建议生产开启）
- `EXPO_PUBLIC_APP_ENV`（可选，默认 `development`）
- `EXPO_PUBLIC_APP_RELEASE`（可选，建议与发版号一致）
- `EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`（可选，`0~1`，默认 `0`）
- `EXPO_PUBLIC_MONITORING_WEBHOOK_URL`（可选，辅助通道）

说明：`EXPO_PUBLIC_*` 会被注入客户端 JS，不能放服务端私密 key。

### 服务端私密变量（仅 Supabase Edge Functions）

- `DEEPSEEK_API_KEY`
- `AMAP_WEB_KEY`

这些变量应通过 Supabase secrets 设置，绝不能出现在客户端代码或仓库里。

## 推荐来源

- 本地：`.env`（不入库）
- CI（GitHub Actions）：Repository Secrets
- EAS Build：项目环境变量或 secrets

## 发版前自检

- 跑 `npm run check:env`
- 跑 `npm run check:release`
- 确认 `docs/release-checklist.md` 对应项已勾选
