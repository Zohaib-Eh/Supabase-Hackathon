# Tick Tock Talk — Design

Party games make everyone download an app and sign up, and most of the room ends up watching instead of playing. Tick Tock Talk turns any screen into a game night in seconds. Players scan a QR code, then pass a ticking bomb around the circle, each adding one word to a shared story. An AI judge stamps nonsense with "NOPE", the fuse decides who's out, and the last player standing wins.

## Flow
1. TV opens site → room created → code + QR + joined players.
2. Phone scans QR → name → joins (anonymous auth). First joiner = host, gets START (min 3).
3. Round start: Mistral writes ONE funny question, shown all round.
4. Bomb passes around circle in seat order. Holder types ONE word; letters appear live on TV.
5. Gemini Decision 1 judges: input = question + story so far + new word; yes/no "sensibly continues?". `noul` >= CUTOFF → word added, bomb to next alive player, fresh fuse. Else NOPE, same holder, fuse NOT reset. Judge error → accept.
6. Fuse: fixed length (FUSE_MS ≈ 10s), hidden; only stages shown (spark → hot → shaking/fast beeps).
7. Boom: holder eliminated; their half-typed text added as "last words"; bomb to next alive player, fresh fuse.
8. Last alive wins → winner screen + story replay. Host: PLAY AGAIN.

## Approaches
- **A. Plain HTML/JS + supabase-js CDN + one Edge Function (chosen):** no build step, fastest, least to break in 90 min.
- B. Vite + React: scaffolding/build costs 10+ min.
- C. Next.js: server features unneeded; Edge Function is the server.

## Supabase
Anonymous Auth · Database (rooms, players, words, judgements; `fuses` table with no client read) · Realtime Postgres Changes (state) · Broadcast (typing, NOPE) · Presence (who's online) · Edge Function `game` (create/join/start/submit/tick, owns fuse; keys in secrets only).

## Non-goals
Accounts, teams, cross-round scoring, choosing bomb target, keys in browser.
