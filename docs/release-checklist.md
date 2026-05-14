# 发布清单（Release Checklist）

发版前按顺序勾选。可分两档：

- **A. 内测包**：给亲友 / TestFlight / 内部分发，先跑通 A + 核心 B + C。
- **B. 应用商店**：在 A 的基础上，必须再完成 **§6 合规与商店**。

---

## 如何使用

1. 本次发版负责人复制本页为「发版记录」（可记在 Issue / 备忘录），写上**版本号、日期、环境（staging / production）**。
2. 从上到下勾选；有一项不通过，**冻结发版**或注明风险再发。

---

## A. 内测包（最小闭环）

### 1) 代码质量

- [ ] `npm ci` 无报错
- [ ] `npm run ci:check`（typecheck + lint + test）
- [ ] 本地有 Deno 时执行 `npm run check:functions`；或确认 **GitHub Actions** 里 **functions-quality** job 已绿
- [ ] 如有数据库或 Functions 变更，相关 PR 已 review

### 2) 环境变量（目标环境与构建一致）

按 `docs/environment-strategy.md` 核对本包实际打进包里的变量（EAS / CI / 本地 `.env`）：

- [ ] `EXPO_PUBLIC_SUPABASE_URL`
- [ ] `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- [ ] （建议）`EXPO_PUBLIC_SENTRY_DSN`，且 `EXPO_PUBLIC_APP_ENV`、`EXPO_PUBLIC_APP_RELEASE` 与本包版本一致
- [ ] 运行 `npm run check:env`（**在将要发版用的那套环境变量下**执行）通过；生产若 `EXPO_PUBLIC_APP_ENV=production`，注意 Sentry 告警提示
- [ ] 仓库内无真实密钥、token、私钥

### 3) Supabase（与本次包连的环境）

- [ ] `supabase/migrations/` 已合入且顺序正确；目标库已 `supabase db push`（或等价 SQL 已执行）
- [ ] Edge Functions 已部署且与客户端调用名一致（例如 `ai-plan`、`amap-proxy`）
- [ ] Supabase Dashboard → Secrets 已配置：`DEEPSEEK_API_KEY`、`AMAP_WEB_KEY` 等（视功能而定）
- [ ] 对关键函数做过 **smoke**：例如匿名/登录后 `invoke` 成功或得到预期错误码

### 4) 产品回归（真机，最小集）

至少 **1 台 iOS + 1 台 Android**（或目标平台二选一但必须有一种真机）：

- [ ] 注册 / 登录 / 退出
- [ ] 今日计划生成；**AI 不可用**时仍有 fallback 文案/流程可继续
- [ ] 定位相关：**允许**与**拒绝**权限时 App 不崩溃、有合理提示
- [ ] 匹配列表 → 进入聊天 → 收发至少一条
- [ ] 个人资料编辑与保存

### 5) 构建与分发（内测）

- [ ] `eas build --profile preview`（或你项目惯用 profile）**成功出包**
- [ ] 安装包能启动进首页；冷启动 **2 次**无白屏闪退
- [ ] 记录：**build 链接 / 版本号 / commit SHA / 回滚方式**（回退上一版本包或关闭后端开关）

---

## B. 应用商店上架（在 A 全部完成后再做）

### 6) 合规与商店材料

按渠道（Apple / 国内安卓市场）要求可能不同，至少自检：

- [ ] **隐私政策** URL 可访问；内容与数据收集（账号、定位、第三方 SDK）一致
- [ ] App 内或商店详情中 **权限说明**与系统申请文案（如定位）一致
- [ ] （若适用）**账号删除**或联系删除路径；儿童/敏感内容等按平台政策自检
- [ ] 截图、描述、年龄分级、备案/资质等按目标市场准备完毕

### 7) 生产加固（建议商店前完成）

- [ ] Sentry 生产项目已区分 **environment / release**；重大问题有通知渠道（邮件/群）
- [ ] （可选）崩溃符号表 / Source Map 已按文档配置，便于定位栈
- [ ] 数据库 **RLS** 与敏感 RPC 做过一次安全自查（防止仅靠客户端隐藏入口）

---

## 附：发版后 24 小时内

- [ ] 看 Sentry：是否有新崩、是否有与本次变更相关的异常峰值
- [ ] 看 Supabase：**API / Functions** 错误率与配额（高德、AI 等）
- [ ] 记录本次问题与回滚是否触发，更新 `docs/launch-gap-tracker.md` 若需要
