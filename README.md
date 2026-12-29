# Megan — FreeStack AI (Vercel + Neon)

Full-stack Next.js (App Router) website for running the best free models from **OpenRouter** and **Google AI Studio**, deployed on **Vercel** with **Neon PostgreSQL** for persistent conversation storage.

## Stack
- **Frontend:** Next.js 15 + React 19 + TypeScript + Tailwind CSS (Vercel)
- **Backend API:** Next.js Route Handlers (`/api/chat`, `/api/models`, `/api/conversations`, `/api/health`)
- **Database:** Neon Serverless PostgreSQL (`@neondatabase/serverless`)

## 1. Push to your `megan` GitHub repo
Unzip this project, open a terminal inside the folder, and run:

```bash
git init
git add .
git commit -m "Initial commit: FreeStack AI (Next.js + Vercel + Neon)"
git branch -M main
git remote add origin https://github.com/<YOUR-USERNAME>/megan.git
git push -u origin main
```

## 2. Set up Neon PostgreSQL
1. Create a free database at https://console.neon.tech
2. Copy your **Connection String** (`postgresql://...`).
3. Optional: run `db/schema.sql` in the Neon SQL Editor (tables are also auto-created automatically on first API call).

## 3. Deploy on Vercel
1. Go to https://vercel.com/new and import your `megan` repository.
2. Add these **Environment Variables**:
   - `DATABASE_URL` — your Neon Postgres connection string
   - `OPENROUTER_API_KEY` — optional (from https://openrouter.ai/keys)
   - `GOOGLE_AI_STUDIO_API_KEY` — optional (from https://aistudio.google.com/apikey)
3. Click **Deploy**.
