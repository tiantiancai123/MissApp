# 上线差距跟踪（当前仓库）

目标：不改业务功能前提下，先把“可持续发布”的工程底座补齐。

## 已完成

- [x] Supabase 客户端配置改为环境变量读取（去除硬编码 key）
- [x] App 侧 TypeScript 校验可执行（`npm run typecheck`）
- [x] App 侧 ESLint 校验可执行（`npm run lint`）
- [x] GitHub Actions 自动跑质量检查（App + Edge Functions）
- [x] 发版检查清单落库（`docs/release-checklist.md`）
- [x] PR 模板接入上线检查项（`.github/pull_request_template.md`）
- [x] 增加发布前总闸门（`npm run check:release`）
- [x] 监控基础模块接入（全局异常捕获 + 可选 webhook）
- [x] 单元测试基线接入（Vitest + 首个测试用例）
- [x] 手动触发的 preview 构建流水线（GitHub Actions）
- [x] 环境变量分层策略文档化（`docs/environment-strategy.md`）
- [x] PR 自动触发 preview 构建并回传链接评论（有 `EXPO_TOKEN` 时）

## 剩余主要差距

- [x] 生产级监控平台基础接入（Sentry SDK，可通过 `EXPO_PUBLIC_SENTRY_DSN` 启用）
- [x] 上线审核必备 P0：举报 / 屏蔽 / EULA 同意 / 应用内账号删除 / iOS Photo 用途说明（详见 `pre-launch-optimization.md` 2026-05-11 执行记录）
- [ ] 自动化测试覆盖仍偏低（目前仅基础单测）
- [ ] Fork PR 场景下 secrets 不可用时，preview 构建会自动跳过
- [ ] 依赖版本整体偏旧（Expo/RN 代际升级计划未制定）

## 建议优先级

1. 监控接入：先有可观测性，再扩测试。
2. 主链路自动化测试：登录、计划、路线、匹配聊天。
3. 预发构建自动化：至少 nightly 或手动触发 preview build。
4. 依赖升级计划：按里程碑分批升级，避免一次性大迁移。
