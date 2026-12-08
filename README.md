# Focus Faster

A macOS menu-bar app for work accountability through voice logging. Create tasks, press a global shortcut to open a small overlay, and speak a progress update. Whisper transcribes it, and Claude cleans up the transcript, detects finished sub-steps and suggests new ones.

**Status:** working prototype, built and used by one person. Expect rough edges. It is not a finished product, and you bring your own backend and API keys.

## What is in the repo

| Path | What it is |
| --- | --- |
| `electron/`, `src/` | Desktop app (Electron Forge + Vite + React + Tailwind, SQLite via better-sqlite3) |
| `web/` | Web app and landing page (React + Vite, deployable on Vercel) |
| `supabase/` | Postgres migrations (with row-level security) and Deno Edge Functions that proxy Whisper and Claude so API keys stay server-side |
| `ios/` | SwiftUI iOS app, widget and App Intents (project generated from `ios/project.yml` with XcodeGen) |
| `prd.md`, `MOBILE_PLAN.md`, `LANDING_PAGE_PLAN.md` | Product spec and design notes |

## Setup

You need Node 20+, a Supabase project of your own, and OpenAI and Anthropic API keys.

1. `cp .env.example .env` and fill it in. `SUPABASE_URL` and `SUPABASE_ANON_KEY` must point at your project. The anon key is a public client key; your data is protected by the row-level-security policies in `supabase/migrations`.
2. `cp web/.env.example web/.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Apply the schema and deploy the functions: `supabase link`, `supabase db push`, `supabase functions deploy <name>`, then `supabase secrets set OPENAI_API_KEY=... ANTHROPIC_API_KEY=...`.
4. Install and run:

```bash
npm install
npm start                               # desktop app in dev mode
cd web && npm install && npm run dev   # web app at http://localhost:5173
```

Other scripts: `npm run typecheck`, `npm test` (Vitest, run under Electron's Node), `npm run test:e2e` (Playwright), `cd web && npm test`.

### iOS

Open `ios/Focus.xcodeproj` (or run `xcodegen` in `ios/`). Set your own development team and bundle identifiers (the defaults are `com.focusfaster.app`), and add your Supabase URL and anon key through `ios/Config/*.xcconfig` (git-ignored).

### Notes

- Identifiers such as `com.focusfaster.app` and the app group are placeholders. Replace them with your own before signing.
- The privacy and terms pages use `contact@example.com`. Replace it with your own contact address.
- Releases are served from a public `app-releases` bucket in your own Supabase Storage.

## License

MIT. See `LICENSE`.
