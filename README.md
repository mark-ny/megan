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

## Megan Core motion design

The welcome screen features an original procedural 3D sparkle sculpture rendered with Three.js. The geometry, lighting, camera and orbital tracks are editable in `src/components/MeganCore.tsx`. No remote visual assets or model credentials are needed. The canvas is decorative, lazy-loaded, and removed when a conversation starts. It pauses at the user's command and does not render additional frames while offscreen or the document is hidden. Reduced-motion and unsupported WebGL devices see a static SVG. The rest of the workspace uses short, purposeful interface transitions that respect reduced motion.
