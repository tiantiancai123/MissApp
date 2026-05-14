# 上线就绪路线图（按执行顺序：性能 → 依赖 → 审核 → 测试）

目标：从当前仓库推进到 **可发生产/商店** 的版本。完成一项勾一项；阻塞项在 PR 或发版记录里注明。

---

## 阶段 1：性能（P1）

**目标**：降低无用耗电与日志开销、保活可配置、地图 Key 可环境化；不做大规模重写。

- [x] **Edge Function 保活间隔可配置**（`EXPO_PUBLIC_EDGE_KEEPALIVE_INTERVAL_MS`，有上下限），默认仍为 4 分钟。
- [x] **Release 下减少 `console` 噪音**：`logDebug` 仅在 `__DEV__` 写 `console.log`，内存缓冲区行为不变（调试弹窗仍可用）。
- [x] **高德 JS KEY 环境变量化**：`EXPO_PUBLIC_AMAP_JS_KEY`，未设置时回退到仓库内示例值（开发便利）。
- [ ] **性能自测（真机）**：冷启动、Hub 首屏、开地图/定位各 1 次，记录明显卡顿再针对性优化（列表虚拟化等属下一阶段）。（发版前由负责人在真机完成并在此勾选。）

**本阶段完成定义**：上述前三项已合入主分支 + 真机自测记录一次（可写在发版 Issue 里）。

---

## 阶段 2：依赖（P2）

**目标**：可控地减少已知漏洞、明确升级路径；**不在此阶段做大版本 Expo 一刀切**。

- [x] 执行 `npm audit`，对 **无破坏性** 的修复采用 `npm audit fix`（或记录为 known issue）。（结果见下文「依赖审计记录」。）
- [x] 在仓库记录 **Expo / RN 目标版本** 与**预计窗口**（见下文「升级说明」）。
- [x] CI 使用锁文件安装（`npm ci`），与 `release-checklist` 对齐。（`.github/workflows/ci.yml` 已使用 `npm ci`。）

**升级说明（长期）**：

- 当前栈为 **Expo 48 / RN 0.71**，全面升级需**单独分支 + 回归清单**，不要与大型业务改版同发。
- 建议顺序：阅读 [Expo SDK 升级指南](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/) → 逐级升 SDK → 修 breaking → 真机全链路。

**本阶段完成定义**：audit 已处理或已文档化剩余风险 + 升级计划有明确 owner/季度。

---

## 阶段 3：应用商店与审核（P3）

**目标**：材料与 App 内入口满足常见应用商店对「隐私 / 账号」的最低要求。

- [x] **隐私政策 URL** 使用 `EXPO_PUBLIC_PRIVACY_POLICY_URL`；设置内提供「隐私政策」入口（无外链则入口不展示或隐藏）。
- [x] **生产环境建议**：`check:env` 对 `production` 且无 Sentry DSN 告警（已有）；「无隐私政策 URL」告警已加入 `scripts/check-env.mjs`。
- [ ] 准备**商店素材**：截图、描述、年龄分级、权限说明与 `app.json` / 系统弹窗文案一致。
- [ ] （若适用）**账号删除**或联系删除路径 — 按你目标市场上线要求补齐。

**本阶段完成定义**：隐私链接可配置并已验证可打开 + 清单 §B 在 `docs/release-checklist.md` 可勾选。

---

## 阶段 4：测试（P4）

**目标**：自动化守住主链路基线，真机作最终裁决。

- [x] **Vitest 扩展**：至少覆盖 `plansApi` / `savePlan` + `loadMyPlans` 的 mock 行为（与现有 `authErrors` 同模式）。见 `src/lib/plansApi.test.ts`。
- [ ] （可选）**Maestro / Detox** 选一条冒烟：登录后进入 Hub — 另立里程碑，不阻塞首发若人工回归充分。
- [ ] 每次发版跑通 `npm run check:release` + CI 全绿。

**本阶段完成定义**：`npm run test` 包含主数据层用例 + 发版前执行 `release-checklist` 中回归项。

---

## 汇总：可上线版本（Minimum Shippable）

同时满足：

1. P1 中「代码项」已完成，且有一次真机性能主观验收。  
2. P2 中 audit/风险已处理或书面接受。  
3. P3 中隐私与审核材料按目标渠道就绪。  
4. P4 中测试与 `release-checklist` A 档全部勾选。

此后仅差 **EAS 生产构建、商店提交、灰度策略** 等发布动作。

---

## 依赖审计记录（P2）

在合并或发版前执行 `npm audit`；若 `npm audit fix` 可消除 **低风险、无破坏性** 漏洞则采纳；其余在下方登记 **接受风险原因** 与 **跟进计划**。

| 日期 | `npm audit` 概要 | 处理 |
|------|-------------------|------|
| 2026-05-09 | 已执行 `npm audit fix`（非破坏性，变更 5 个传递依赖）；剩余 **36** 项（多为 Expo 48 / RN 0.71 / `@sentry/react-native@4` 等传递链，修复需 `npm audit fix --force` 并伴随大版本升级） | 接受至 **Expo SDK 逐级升级** 里程碑统一处理；客户端不直接执行恶意 `babel` 输入时多数为开发链 / 低暴露面风险 |

---

## 执行记录（维护时更新）

| 日期 | 阶段 | 动作摘要 |
|------|------|----------|
| 2026-05-09 | P1/P3/P4 | 保活可配置、debugLog、amap env、隐私政策入口与 check-env、plansApi 单测 |
| （由你在发版或合并后填写） | | |
