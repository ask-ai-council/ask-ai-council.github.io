# AI COUNCIL 2.0

Different AIs work on one task together and give one answer. The site also makes pictures, videos and 3D parts (STEP).
Live: https://ask-ai-council.github.io

## How it works

- `src/`: the website (React, Vite). `council.ts` runs a question step by step, `make.ts` makes pictures, videos and parts.
- `supabase/functions/council/`: the server. `router.ts` chooses the AIs, `team.ts` holds the teamwork, `calc.ts` recalculates numbers, `providers.ts` and `services.ts` talk to the providers, `account.ts` connects a person's own accounts.
- `supabase/migrations/`: the database tables and who may read them.

## Rules that must stay true

- Each person uses only their own AI accounts. The administrator's keys are never used for anyone else.
- Keys are stored in Supabase Vault or Supabase secrets, never in this repository or in the browser.
- "Working" is only shown after an AI has really answered.

## Working on it

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` (both public) in `.env`, then `npm install` and `npm run dev`. A push to `main` publishes the site. The server runs the version whose commit is named in the Supabase function `council`.
