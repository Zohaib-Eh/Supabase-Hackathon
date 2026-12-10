# Tick Tock Talk 💣

A phone-controlled party game for the big screen. Built at Supabase Builder Day London.

Put `index.html` on a TV or laptop and press **Host**. Everyone scans the QR code to join; no app or sign-up needed. A bomb passes around the circle, and each holder adds **one word** to a shared story. An AI judge (Gemini Decision 1) stamps nonsense with **NOPE**, and that player keeps the bomb. If the hidden fuse runs out, the holder is eliminated. The last player standing wins, and the whole story replays.

## Supabase
- **Anonymous Auth** identifies every player and screen without sign-up.
- **Database** holds rooms, players, words and judgements. The fuse deadline lives in a table clients can never read.
- **Realtime**: Postgres Changes for game state, Broadcast for live typing and NOPE stamps, Presence for who's connected.
- **Edge Function `game`** is the referee: create, join, start, submit and tick. It owns the fuse, calls Mistral for the round's question and Gemini Decision for judging. API keys stay in function secrets.

## Run
Static site, no build step: serve the repo root. Backend: `supabase db push` and `supabase functions deploy game`, with secrets `GEMINI_API_KEY` and `MISTRAL_API_KEY` (optional; a fallback question list is used without it).

Tune `FUSE_MS` and `CUTOFF` in `supabase/functions/game/logic.ts`.
