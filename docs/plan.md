# Tick Tock Talk Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** Realtime one-word-story bomb party game: TV screen + phone controllers.
**Architecture:** Static `index.html` (TV) and `play.html` (phone) using supabase-js from CDN. One Edge Function `game` owns all state + hidden fuse; TV polls `tick` ~1/s. Clients read state via Postgres Changes; typing via Broadcast; online via Presence.
**Tech Stack:** Supabase (Postgres, Anonymous Auth, Realtime, Edge Functions/Deno), Mistral (`mistral-small-latest`), Gemini Decision 1, Vercel static.
**Spec:** `docs/design.md`

## Global Constraints
- API keys only in Edge Function secrets (`MISTRAL_API_KEY`, `GEMINI_API_KEY`).
- Config in one place: `FUSE_MS = 10000`, `CUTOFF = 0.5`, `MIN_PLAYERS = 3` (top of `supabase/functions/game/logic.ts`).
- Works on iOS Safari; no build step; commit + push after every task.

## Review Focus
- Holder submits after fuse expired → treated as boom, not accepted.
- Non-holder calls submit → rejected.
- Word with spaces / empty → trimmed to first word; empty rejected client-side.
- Judge/Mistral down or slow (>4s) → accept word / fallback question.
- Holder disconnects → fuse runs out → eliminated (no special case).

---

### Task 1: Schema
**Files:** Create `supabase/migrations/0001_init.sql`
- rooms(id uuid pk, code text unique, status text default 'lobby' [lobby|playing|over], question text, holder uuid, winner uuid, stage int default 0, created_at)
- players(id uuid pk default gen_random_uuid(), room_id fk, user_id uuid, name text, color text, seat int, alive bool default true)
- words(id bigserial pk, room_id, player_id, word text, kind text default 'ok' [ok|last], created_at)
- judgements(id bigserial, room_id, player_id, word, prob float, accepted bool, created_at)
- fuses(room_id pk, deadline timestamptz) — RLS on, NO policies.
- RLS on all; `select` to `authenticated` on rooms/players/words/judgements; no client writes.
- Add rooms, players, words to `supabase_realtime` publication.
- [ ] Apply with `npx supabase db push`; expect success. Commit.

### Task 2: Pure game logic + test
**Files:** Create `supabase/functions/game/logic.ts`, `supabase/functions/game/logic.test.ts`
- `nextAlive(players: {id,seat,alive}[], currentId: string): string` — next alive by seat, wrapping.
- `stageFor(msLeft: number, fuseMs: number): 0|1|2|3|4` — 4 = boom (msLeft<=0); >60% left →1; >25% →2; else 3.
- `firstWord(s: string): string` — trim, first whitespace token, max 30 chars.
- Test asserts: wrap-around skips dead; stage boundaries; `firstWord("  hi there ")==="hi"`.
- [ ] Run `node --experimental-strip-types supabase/functions/game/logic.test.ts` → no assertion error. Commit.

### Task 3: Edge Function `game`
**Files:** Create `supabase/functions/game/index.ts`
POST `{action, ...}` with user JWT; service-role client for writes; caller = `auth.getUser()`.
- `create` → room with random 4-letter code; returns `{room_id, code}`.
- `join {code,name}` → player (seat = count, color from palette); idempotent per user_id; returns player.
- `start {room_id}` (caller must be seat 0) → all alive, delete words, question = Mistral (fallback list), holder = seat 0, status playing, fuse deadline = now+FUSE_MS.
- `submit {room_id, word}` (caller must be holder) → if fuse expired → boom; else judge (Gemini, 4s timeout, error→accept); insert judgement; pass → insert word, holder=nextAlive, new fuse; returns `{ok}`.
- `tick {room_id, typed}` → stage from fuse; update rooms.stage if changed; stage 4 → boom(typed): insert 'last' word if non-empty, holder alive=false, if 1 alive → status over + winner, else holder=nextAlive + new fuse. Returns `{stage}` only.
- Gemini: POST `https://generativelanguage.googleapis.com/v1beta/decisions`, header `x-goog-api-key`, body `{model:"gemini-decision-1", input, questions:{fits:{type:"noul",instructions}}}`, read `answers.fits.noul`.
- [ ] Deploy `npx supabase functions deploy game`; curl `create` with anon session → returns code. Commit.

### Task 4: TV screen
**Files:** Create `index.html`, `config.js` (URL + anon key), `style.css`
- Anon sign-in → `create` → lobby: code, QR (qrcode CDN) to `play.html?code=XXXX`, player circle.
- Subscribe postgres_changes on rooms/players/words for room; channel `room:<id>` broadcast `typing`/`nope`, presence.
- Playing: circle with bomb on holder, question, live typing, fuse stage visuals, story colored by player, NOPE stamp, boom animation + WebAudio beep. Poll `tick` every 1s with last typed text.
- Over: winner + story replay word by word.
- [ ] Open in browser, room code shows. Commit.

### Task 5: Phone screen
**Files:** Create `play.html`
- Code prefilled from `?code`; name → `join`. Waiting view; your-turn view (question, last 5 words, single-word input blocking spaces, SEND, vibrate/flash); broadcast `typing` on input; on `{ok:false}` broadcast `nope` + shake; dead view; host START / PLAY AGAIN.
- [ ] Two browser tabs + TV: join, start, submit, NOPE, boom, winner. Commit.

### Task 6: Deploy + submit
- [ ] `npx vercel --prod`; set `<title>`, meta description, favicon; push; submit URL + repo.
