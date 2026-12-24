# AI COUNCIL 2.0

ChatGPT, Claude, Gemini and Groq answer one question, challenge each other, reply, and produce one decision.

- `src/`: the website (React, Vite).
- `supabase/functions/council/`: the server. It calls the four official APIs and holds the instructions for the debate.
- `supabase/migrations/`: the database tables and their access rules.
- `npm test`: server tests with simulated AI replies.

Copy `.env.example` to `.env` and fill in the two public Supabase values, then run `npm install` and `npm run dev`.

AI keys are Supabase secrets, never files here: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`.
Only the first confirmed account can use the AIs.
