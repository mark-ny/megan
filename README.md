# Megan — AI Workspace

A Next.js workspace for OpenRouter and Google AI Studio with chat, side-by-side model comparison, reusable prompts, and a model directory.

## Getting started

```sh
npm ci
npm run dev
npm run build
```

**Default mode:** visitors can connect their own API keys for the current page session. Chat history stays in browser session storage. No shared server keys or Neon data are accessible. Google model IDs are a curated starting list; access, limits and pricing depend on the user's provider account. The workspace supports text chat, not image uploads.

**Optional private workspace:** configure `MEGAN_WORKSPACE_PASSWORD` as a strong random password of at least 24 characters in the hosting environment, then redeploy. Sign in using username `megan` and that password. Only this authenticated single-owner mode may use configured server API keys and Neon conversation history. Do not share this password or use single-owner mode as a multi-user service. For a public multi-user app, implement user sign-in, database ownership and usage limits.

Optional server variables (private workspace only):
- `DATABASE_URL` — Neon connection string; schema is created on first authorized use.
- `OPENROUTER_API_KEY` — OpenRouter key.
- `GOOGLE_AI_STUDIO_API_KEY` — Google AI Studio key.

Never commit actual credentials. Set them under Vercel Environment Variables. Check provider billing and free-tier limits independently. OpenRouter requests use free-designated models only. Requests have bounded input and output sizes. No provider credentials are needed to build the application.
