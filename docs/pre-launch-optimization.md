# 上线前综合优化清单

> 目标：在不重写业务的前提下，把当前仓库推到「Apple / 国内安卓商店都能过审 + 真机不翻车」的状态。
>
> 与已有 `docs/launch-gap-tracker.md` / `docs/ship-readiness-roadmap.md` / `docs/release-checklist.md` 配套使用：那三份偏「工程底座」与「发版动作」，本文件偏「最后一公里：审核 / 隐私 / 安全 / 性能 / 测试」的具体补齐。

按 P0/P1/P2 排序，前两档是上线必做。

---

## P0 — 阻塞上架（必须做）

### 1. 内容审核 / UGC 治理（Apple 1.2 + 1.4 / 国内安卓常见自审条款）

应用包含 UGC（聊天消息、朋友圈动态、个人资料 bio + 头像 + 昵称），但目前：

- ❌ 没有「举报」入口（消息、动态、个人主页）
- ❌ 没有「屏蔽 / 拉黑」用户
- ❌ 没有违规内容自动过滤或人工处理流程
- ❌ 注册时没有 EULA / 隐私政策同意勾选（Apple 1.2 要求）
- ❌ 没有未成年人分级 / 风险提示

落地建议（最小可用版本）：

1. 新增表 `public.user_blocks (blocker uuid, blocked uuid, created_at, primary key)` + RLS（自己读写自己的）。在 `loadMyMatches` / 朋友圈 feed / 个人主页查询里 join 过滤掉对方 == 我屏蔽的 / 我被屏蔽的。
2. 新增表 `public.reports (id, reporter uuid, target_type text, target_id uuid, reason text, created_at)` + RLS（自己只能 insert）。在以下入口加按钮：
   - 聊天界面的对方头像长按 → 「举报 / 屏蔽 / 删除匹配」
   - 朋友圈每条动态的「⋯」菜单 → 「举报 / 屏蔽作者」
   - 个人主页右上角「⋯」→ 「举报 / 屏蔽」
3. 注册（`AuthForm` 在 `mode==='register'` 时）加一个必勾 checkbox：「我已阅读并同意《用户协议》《隐私政策》」，未勾不让点提交。两份文件 URL 通过 env 配置（已有 `EXPO_PUBLIC_PRIVACY_POLICY_URL`，新增 `EXPO_PUBLIC_TERMS_URL`）。
4. （可选但建议）服务端 / 前端加一个本地敏感词过滤兜底（messages.body / posts.body / profiles.user_name|bio insert 前过一轮）。

### 2. 应用内账号删除（Apple 5.1.1(v) 强制）

仅设置里有「编辑资料 / 退出登录」，没有删除账号入口。Apple 自 2022 起对所有「允许账号注册」的 App 强制要求 in-app 删除，不能只给联系方式。

落地：

- 设置弹窗加红色 destructive 按钮「注销账号」→ 二次确认弹窗 → 调用一个 `delete_my_account` Edge Function（service_role 权限，删 `auth.users` + 我所有的 posts/comments/likes/matches/messages/checkins/profile/avatar 文件）。
- 客户端 logout 后回到登录页。
- README + 隐私政策同步注明「应用内可删除账号，删除后 X 天内异步清理备份」。

### 3. 安全 — 立刻可改

- **`supabase/functions/amap-proxy/index.ts:12` 注释里写着 `AMAP_WEB_KEY=20504c68051b8ace08c1d5aaa12914cd`**，看起来是真 key。立刻改成 `<your-amap-web-key>` 占位，并请你回到高德控制台把这把 key **revoke / 重置**。
- DB 加 `CHECK (char_length(...) <= N)` 约束，防止刷数据：
  - `messages.body` ≤ 1000
  - `posts.body` ≤ 2000
  - `post_comments.body` ≤ 500
  - `profiles.user_name` ≤ 30，`profiles.bio` ≤ 200
- `amap-proxy` Edge Function 加最简单的 per-user-per-minute 限频（用 KV / 数据库 + RLS 都行），防止有用户拿合法 token 刷高德配额。
- 检查 `posts/post_likes/post_comments` 的 RLS（migrations 里没明确放出 INSERT 限制为 author_id = auth.uid()），补齐。
- `avatars` / `post-images` bucket 当前是 `public`：保留 public 没问题（路径里有 uuid 已经不可枚举），但要在 Storage 上限制 `file_size_limit` + `allowed_mime_types`（PNG/JPEG/WebP，≤ 5MB）。

### 4. 隐私 / 合规

- 隐私政策内容必须明确披露：
  - 收集前台 / 后台位置（用途、保留期）
  - Sentry 上报内容（设备型号、OS 版本、错误堆栈、用户 id）
  - 第三方：Supabase（数据存储）、高德（地图 / POI / 反查）、DeepSeek（AI 计划文案）
- iOS `Info.plist` 已有 NSLocation 三段说明 ✓；建议追加 `NSPhotoLibraryUsageDescription`（动态发图 / 头像选图都用到 expo-image-picker），目前没声明，**iOS 会直接拒**。
- iOS 后台位置用于自动打卡，是非常敏感的权限。上架时务必在 App Store Review Notes 里说明「why we need always location」，否则常被打回。
- Android `app.json` permissions 已有 BACKGROUND_LOCATION + FOREGROUND_SERVICE_LOCATION ✓，但当前没在前台明显告知用户，建议进入 `TodayRouteScreen` 时弹一次 explainer。

### 5. iOS / Android 必备的能进商店的小项

- iOS 14+ 新增 `INFOPLIST_KEY_NSUserTrackingUsageDescription`：如果**任何**第三方 SDK 涉及跨 App 跟踪，需要 ATT。Sentry 默认不开；DeepSeek / 高德 REST 也不属于。⚠️ 但只要 `Info.plist` 不声明，**审核员认为没用就好**——别画蛇添足声明再说 No。
- 加 `app.json` 的 `ios.infoPlist.NSPhotoLibraryUsageDescription` 与 `NSCameraUsageDescription`（如果以后开自拍）。
- iOS bundle identifier 是 `com.danney.soloweekend` ✓ 已唯一。

---

## P1 — 强烈建议（影响过审难度 / 真机口碑）

### 6. 性能

- **仓库瘦身**：`starter/` 根目录有 5 个 APK（合计 ~150MB）虽然不在 git 跟踪里，但是占工作区且容易被误传。删除或挪到 `~/Downloads`。
- **assetBundlePatterns**：`app.json` 是 `"**/*"`，意味着所有静态资源（包括 `node_modules` 里的）都会进 bundle。改为只白名单 `assets/**` 或具体目录可显著缩小 APK。
- **HubScreen 30 秒轮询**：当前不区分前后台，回到桌面也在跑。改成 `AppState === 'active'` 时再轮询；或者换成对 messages/checkins 的 Realtime 订阅 + 进入页面 refresh once。
- **大屏拆分**（可选）：`MatchesScreen.tsx` 1352 行 / `TodayRouteScreen.tsx` 948 行 / `FootprintsScreen.tsx` 617 行，建议至少把 Modal 拆出去（添加好友 Modal、邀请 Modal、发动态 Modal）。降首屏 JS parse + 让 React 只 re-render 必要片段。
- **图片**：动态、头像走 `<Image>` from `CachedImage`（基于 expo-image），但 `post-images` 上传时未做客户端压缩 / resize。建议 `expo-image-manipulator` 压到 1280px @ 0.7 jpeg。
- **AMap WebView**：登录后立刻 mount，而不是等到第一次需要 web 定位时。当前 `App.tsx` 已经常驻 mount，OK，但要确认其在登录前不可见 / 不抢资源。

### 7. 监控 / 可观测

- Sentry init 改为 `App.tsx` 文件顶层同步调用（目前在 `useEffect` 里），让 `setGlobalHandler` 第一时间装上，捕获更早的崩溃。
- `monitoring.ts` 在生产环境默认 `tracesSampleRate=0`，可以开 0.05~0.1 看核心路径耗时。
- Sentry `beforeSend` 加一个白名单脱敏：把 `email`/`phone` 替换为 hash，避免合规风险。
- 监控面板上配 1 条告警：单用户 1 分钟内调 `amap-proxy` > N 次 → 邮件提醒（防刷高德配额）。

### 8. 测试

当前自动化测试覆盖：`authErrors`、`dayOutPlan`、`plansApi`、`navigationReducer`、`check-env` —— 主链路（matchApi、checkinApi、profileApi、aiPlan invoke 失败兜底、locationTask 后台打卡逻辑）一个没有。

补的优先级：

1. `matchApi.loadMyMatches` 的 mock 行为（已有 plansApi 范式可抄）。
2. `checkinApi`：地点距离、自动打卡防重逻辑。
3. `profileApi.uploadAvatar`：路径生成、错误回退。
4. `aiPlan.generateAiPlan`：所有失败分支都正确 fallback 到本地随机。
5. RPC `rpc_trigger_match` 写一份 SQL fixture + 用 `supabase test db` 跑（pgTAP），验证不会跨用户写入。

---

## P2 — 长期 / 上线后跟进

### 9. 依赖大版本

- 当前 Expo 48 / RN 0.71（2023 年 Q1）。Expo 50 / 51 / 52 已发布，RN 已到 0.74+。Apple 偶尔会要求最低 iOS SDK，老 Expo 早晚被 EAS 拒构建。
- `@sentry/react-native@4.x` 落后两个大版本。
- 升级路径：单独分支 → 一次升一个 SDK → 跑完整真机回归 → merge。**不要与功能合发**。

### 10. e2e

- Maestro 写一条冒烟：登录 → Hub → 生成今日计划 → 进入路线 → 退出。
- 接到 CI 后用 EAS Build 出 staging 包跑（一周 1 次或 PR-on-demand）。

### 11. i18n

- 现状全中文写死。日后想出海 / 港澳台繁体，至少需要把 `Alert.alert`、`Text` 文案抽到一份 `strings.ts`。

### 12. UX 小项

- web 端 `Alert.alert` 不工作：`FootprintsScreen` 已用 `confirmAction` 兜底，其他文件多次出现 `Alert.alert`，建议统一封一个 `lib/alert.ts`。
- 离线提示：网络断时 UI 没有显式 banner。可加 `@react-native-community/netinfo` 监听显示「当前离线，操作将延迟同步」。

---

## 「可上线」最小集（在 release-checklist 之上）

满足下列**全部**才算可提交商店：

1. P0 §1 举报 / 屏蔽 / EULA 同意三件套上线。
2. P0 §2 应用内账号删除路径打通且真机走过一遍。
3. P0 §3 注释里的真实 key 已清理 + 已 revoke；DB 字段长度约束已合入；amap-proxy 加了基本限频。
4. P0 §4 隐私政策内容已更新覆盖位置 / Sentry / 三方；iOS Photo Library 用途说明已加。
5. P1 §6 仓库 APK 已清；assetBundlePatterns 已收紧；HubScreen 轮询前后台感知。
6. P1 §8 至少 `matchApi` + `checkinApi` 主路径单测合入。
7. `npm run check:release` 全绿；真机一台 iOS + 一台 Android 走完 `release-checklist` A 档。

---

## 执行记录（每完成一项更新这张表）

| 日期 | 项 | 摘要 |
|------|----|----|
| 2026-05-11 | 文档落地 | 本文件创建（梳理 P0/P1/P2） |
| 2026-05-11 | P0 §3 安全 | amap-proxy 注释里的真实 KEY 改为占位；amap-proxy Edge Function 加内存级 per-user 60次/分钟限频 |
| 2026-05-11 | P0 §3 数据完整性 | migration `20260511150000_p0_moderation.sql`：messages/posts/comments/profiles 长度 CHECK；avatars / post-images bucket 加 5MB / 8MB + jpeg/png/webp 限制 |
| 2026-05-11 | P0 §1 UGC 治理 | 新表 user_blocks + reports（带 RLS）；新增 `lib/moderationApi.ts`；`loadMyMatches` / `loadEnrichedPosts` 客户端过滤已屏蔽用户；通用 `ModerationActionsModal`；接入 UserProfileScreen / MatchesScreen / FootprintsScreen 三处「⋯ → 举报 / 屏蔽」 |
| 2026-05-11 | P0 §1 EULA | AuthForm 注册时强制勾选「同意《用户协议》《隐私政策》」；新增 `EXPO_PUBLIC_TERMS_URL` env；`check-env` 在 production 校验 |
| 2026-05-11 | P0 §2 账号删除 | migration 加 `rpc_delete_my_account` SECURITY DEFINER；新 Edge Function `delete-account`（清 storage + 调 RPC）；SettingsModal 加红色「注销账号」按钮，二次确认 |
| 2026-05-11 | P0 §4 iOS 审核 | app.json 补 `NSPhotoLibraryUsageDescription` + `NSCameraUsageDescription`（缺则 iOS 直接拒） |
| 2026-05-11 | 验证 | `npm run ci:check`（typecheck + lint + 20 个 vitest 用例）全绿 |

## 上线前你还需要在控制台手工做的几件事

1. **高德控制台**：把仓库历史中暴露过的 AMap Web Key（`20504c68...`）revoke / 重置，然后 `supabase secrets set AMAP_WEB_KEY=<new-key>` 推上去。
2. **应用 migration**：`supabase db push` 把 `20260511150000_p0_moderation.sql` 推到生产库。
3. **部署 Edge Function**：`supabase functions deploy amap-proxy delete-account`。
4. **配置环境变量**：把 `EXPO_PUBLIC_TERMS_URL` 与 `EXPO_PUBLIC_PRIVACY_POLICY_URL` 设到 EAS / CI / 本地 `.env`，并准备好真实落地页内容。
5. **隐私政策落地页**内容务必披露：前/后台位置、Sentry、Supabase、高德、DeepSeek。
6. **真机回归**：注册→必勾协议；个人主页/聊天/动态三处「⋯」→ 举报、屏蔽；设置 → 注销账号；屏蔽后对方动态/匹配从列表消失。
