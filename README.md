# Missed Encounters — Starter

Minimal Expo (React Native) + Supabase starter for the "错过社交" MVP.

What this includes
- `package.json` (Expo)
- `App.tsx` — minimal UI with example actions
- `src/lib/supabase.ts` — Supabase client wrapper
- `supabaseConfig.ts` — fill your `SUPABASE_URL` and `SUPABASE_ANON_KEY` here (or use Codespaces secrets)
- `supabase.sql` — SQL to create `users`, `places`, `checkins`, `footprints`, `hearts`, `matches`, `messages`
- `.env.example`, `.gitignore`

Quick start (local)
1. Create a Supabase project at https://app.supabase.com and copy `SUPABASE_URL` and `SUPABASE_ANON_KEY` (anon key).
2. In Supabase Console → SQL Editor, run the SQL in `supabase.sql` to create tables.
3. In this repo, open `starter/supabaseConfig.ts` and set your keys (or set environment variables if using Codespaces).
4. Install and run:

```bash
cd starter
npm install
npm run start
```

5. Open Expo Go on your phone and scan the QR code, or run on simulator.

Using GitHub Codespaces (recommended for working on personal project from company PC)
1. Push repo to a private GitHub repository.
2. Create a Codespace for the repo (top-right ➜ Code ➜ Create codespace).
3. In the Codespace settings, add repository secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`.
4. In the Codespace terminal:

```bash
cd starter
npm install
npm run start
```

Security notes
- Never commit `SUPABASE_ANON_KEY` or `SERVICE_ROLE_KEY` to git. Use Codespaces secrets or local `.env` (ignored).
- Use `anon` key on client; service role keys must only be used from server-side functions.

Next steps I can help with
- Fill the Supabase SQL with additional constraints / functions
- Add Auth UI and example routes
- Create a CI/Codespace devcontainer for fully reproducible environment

