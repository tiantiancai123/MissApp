# Missed Encounters — Starter

Minimal Expo (React Native) + Supabase starter for the "错过社交" MVP.

What this includes
- `package.json` (Expo)
- `App.tsx` — minimal UI with example actions
- `src/lib/supabase.ts` — Supabase client wrapper
- `supabaseConfig.ts` — reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` from environment
- `supabase/migrations/` — source of truth for database schema changes
- `.env.example`, `.gitignore`

Quick start (local)
1. Create a Supabase project at https://app.supabase.com and copy project URL + anon key.
2. In Supabase Console, apply SQL migrations from `supabase/migrations/` (recommended via Supabase CLI).
3. In this repo, copy `.env.example` to `.env`, then fill:
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
4. Install and run:

```bash
cd starter
npm install
npm run start
```

质量检查命令：

```bash
npm run ci:check
npm run test
npm run check:functions
npm run check:release
```

环境变量规范见：`docs/environment-strategy.md`

监控（可选）：

- 设置 `EXPO_PUBLIC_SENTRY_DSN` 后会自动启用 Sentry 错误上报。
- 建议同时设置 `EXPO_PUBLIC_APP_ENV` 与 `EXPO_PUBLIC_APP_RELEASE`，便于线上问题追踪。

5. Open Expo Go on your phone and scan the QR code, or run on simulator.

Using GitHub Codespaces (recommended for working on personal project from company PC)
1. Push repo to a private GitHub repository.
2. Create a Codespace for the repo (top-right ➜ Code ➜ Create codespace).
3. In the Codespace settings, add repository secrets: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
4. In the Codespace terminal:

```bash
cd starter
npm install
npm run start
```

Security notes
- Never commit any real key (including `SUPABASE_ANON_KEY` / `SERVICE_ROLE_KEY`) to git. Use secrets or local `.env` (ignored).
- Use `anon` key on client; service role keys must only be used from server-side functions.

Next steps I can help with
- Fill the Supabase SQL with additional constraints / functions
- Add Auth UI and example routes
- Create a CI/Codespace devcontainer for fully reproducible environment
- Follow release checklist in `docs/release-checklist.md`

