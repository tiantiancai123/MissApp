## 变更说明

- 

## 发布影响

- [ ] 无发布影响（仅文档/注释/重构）
- [ ] 有发布影响（需要回归测试或发版验证）

## 合并前检查

- [ ] `npm run ci:check`
- [ ] `npm run check:functions`（本地无 deno 可跳过，但 CI 必须通过）
- [ ] 相关配置已在环境里设置（`EXPO_PUBLIC_SUPABASE_URL`、`EXPO_PUBLIC_SUPABASE_ANON_KEY`）
- [ ] 涉及数据库变更时，已补充 `supabase/migrations/` 并验证 `supabase db push`
- [ ] 已按 `docs/release-checklist.md` 检查受影响项
