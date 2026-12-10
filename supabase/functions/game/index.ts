import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { CUTOFF, FUSE_MS, MIN_PLAYERS, firstWord, nextAlive, stageFor } from "./logic.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const COLORS = ["#ff5d73", "#ffb703", "#4cc9f0", "#80ed99", "#c77dff", "#ff8fab", "#f4a261", "#2ec4b6", "#e9ff70", "#a0c4ff"];
const FALLBACK_Q = [
  "Why did the goose quit its job?",
  "What really happened at grandma's 90th birthday?",
  "How did the cat become mayor?",
  "What's the worst thing to say on a first date?",
  "Why is the fridge humming at 3am?",
];

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function timed(url: string, init: RequestInit, ms = 4000) {
  return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
}

async function askQuestion(): Promise<string> {
  try {
    const r = await timed("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("MISTRAL_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "mistral-small-latest",
        temperature: 1,
        messages: [{
          role: "user",
          content: "Write ONE short, funny, absurd question for a party game where players answer by building a story one word at a time. Max 12 words. Output only the question.",
        }],
      }),
    }, 6000);
    const q = (await r.json()).choices[0].message.content.trim().replace(/^"|"$/g, "");
    if (q) return q;
  } catch (_) { /* fall through */ }
  return FALLBACK_Q[Math.floor(Math.random() * FALLBACK_Q.length)];
}

// Returns P(yes). Any failure => accept (1).
async function judge(question: string, story: string, word: string): Promise<number> {
  try {
    const r = await timed("https://generativelanguage.googleapis.com/v1beta/decisions", {
      method: "POST",
      headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY")!, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gemini-decision-1",
        input: story
          ? `Question: ${question}\nStory so far: ${story}\nNew word: ${word}\nCandidate sentence: ${story} ${word}`
          : `Question: ${question}\nNew word: ${word}`,
        questions: {
          fits: {
            type: "noul",
            instructions: story
              ? "Read the candidate sentence. Is it a grammatical, coherent start of a story where the last word fits naturally after the words before it? Silly or absurd meaning is fine. Ungrammatical word salad, random unrelated words, or gibberish is not."
              : "Is the new word a real word that could be the first word of a funny story answering the question? Any real noun, verb, adjective, name or opener is fine. Gibberish or non-words are not.",
          },
        },
      }),
    });
    const p = (await r.json()).answers.fits.noul;
    return typeof p === "number" ? p : 1;
  } catch (_) {
    return 1;
  }
}

const setFuse = (room_id: string) =>
  db.from("fuses").upsert({ room_id, deadline: new Date(Date.now() + FUSE_MS).toISOString() });

async function boom(room: any, typed: string) {
  const { data: players } = await db.from("players").select("id,seat,alive").eq("room_id", room.id);
  const w = firstWord(typed);
  if (w) await db.from("words").insert({ room_id: room.id, player_id: room.holder, word: w, kind: "last" });
  await db.from("players").update({ alive: false }).eq("id", room.holder);
  const ps = players!.map((p) => (p.id === room.holder ? { ...p, alive: false } : p));
  const alive = ps.filter((p) => p.alive);
  if (alive.length <= 1) {
    await db.from("rooms").update({ status: "over", winner: alive[0]?.id ?? null, holder: null, stage: 4 }).eq("id", room.id);
  } else {
    await db.from("rooms").update({ holder: nextAlive(ps, room.holder), stage: 1 }).eq("id", room.id);
    await setFuse(room.id);
  }
}

async function fuseLeft(room_id: string) {
  const { data } = await db.from("fuses").select("deadline").eq("room_id", room_id).single();
  return data ? new Date(data.deadline).getTime() - Date.now() : FUSE_MS;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const { data: { user } } = await db.auth.getUser(req.headers.get("Authorization")!.replace("Bearer ", ""));
  if (!user) return json({ error: "unauthorized" }, 401);
  const body = await req.json();
  const { action } = body;

  if (action === "create") {
    const code = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
    const { data, error } = await db.from("rooms").insert({ code }).select().single();
    return error ? json({ error: error.message }, 400) : json({ room_id: data.id, code });
  }

  if (action === "join") {
    const { data: room } = await db.from("rooms").select("id").eq("code", String(body.code).toUpperCase().trim()).single();
    if (!room) return json({ error: "No room with that code" }, 404);
    const { data: mine } = await db.from("players").select().eq("room_id", room.id).eq("user_id", user.id).maybeSingle();
    if (mine) return json(mine);
    const { count } = await db.from("players").select("*", { count: "exact", head: true }).eq("room_id", room.id);
    const name = String(body.name || "Anon").trim().slice(0, 14);
    const { data, error } = await db.from("players").insert({
      room_id: room.id, user_id: user.id, name, seat: count ?? 0, color: COLORS[(count ?? 0) % COLORS.length],
    }).select().single();
    return error ? json({ error: error.message }, 400) : json(data);
  }

  const { data: room } = await db.from("rooms").select().eq("id", body.room_id).single();
  if (!room) return json({ error: "no room" }, 404);
  const { data: me } = await db.from("players").select().eq("room_id", room.id).eq("user_id", user.id).maybeSingle();

  if (action === "start") {
    if (!me || me.seat !== 0) return json({ error: "Only the host can start" }, 403);
    const { data: ps } = await db.from("players").select("id,seat").eq("room_id", room.id).order("seat");
    if (ps!.length < MIN_PLAYERS) return json({ error: `Need ${MIN_PLAYERS} players` }, 400);
    await db.from("words").delete().eq("room_id", room.id);
    await db.from("players").update({ alive: true }).eq("room_id", room.id);
    await db.from("rooms").update({ status: "thinking", winner: null, holder: null, question: null }).eq("id", room.id);
    const question = await askQuestion();
    await setFuse(room.id);
    await db.from("rooms").update({ status: "playing", question, holder: ps![0].id, stage: 1 }).eq("id", room.id);
    return json({ ok: true });
  }

  if (action === "comic") {
    const { data: ws } = await db.from("words").select("word").eq("room_id", room.id).order("id");
    const story = ws!.map((w) => w.word).join(" ");
    try {
      const r = await timed("https://api.mistral.ai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${Deno.env.get("MISTRAL_API_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "mistral-small-latest",
          response_format: { type: "json_object" },
          messages: [{
            role: "user",
            content: `A party wrote this chaotic one-word-at-a-time story answering "${room.question}":\n"${story}"\n` +
              `Turn it into a funny 4-scene animated comic. Return JSON {"title": string, "scenes": [{"emoji": "2-4 emoji showing the scene", "bg": "a dark hex colour", "line": "one dramatic narrator sentence, max 18 words"}]}. Stay faithful to the story's words.`,
          }],
        }),
      }, 12000);
      return json(JSON.parse((await r.json()).choices[0].message.content));
    } catch (_) {
      return json({ title: "The Story", scenes: [{ emoji: "📜✨", bg: "#221a36", line: story }] });
    }
  }

  if (action === "narrate") {
    try {
      const r = await timed("https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_64", {
        method: "POST",
        headers: { "xi-api-key": Deno.env.get("ELEVENLABS_API_KEY")!, "Content-Type": "application/json" },
        body: JSON.stringify({ text: String(body.text).slice(0, 300), model_id: "eleven_flash_v2_5" }),
      }, 10000);
      if (!r.ok) return json({ error: r.status });
      return json({ audio: encodeBase64(new Uint8Array(await r.arrayBuffer())) });
    } catch (e) {
      return json({ error: String(e) });
    }
  }

  // Lightricks LTX video: async job, client polls video_status.
  if (action === "video_start") {
    const key = Deno.env.get("LTX_API_KEY");
    if (!key) return json({ error: "no LTX key" });
    try {
      const r = await timed("https://api.ltx.io/v2/text-to-video", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `ttt-${room.id}-${Date.now() >> 16}` },
        body: JSON.stringify({
          prompt: String(body.prompt).slice(0, 1500),
          model: "ltx-2-3-fast",
          duration: 6,
          resolution: "1280x720",
          generate_audio: true,
        }),
      }, 10000);
      const j = await r.json();
      return j.id ? json({ id: j.id }) : json({ error: JSON.stringify(j).slice(0, 300) });
    } catch (e) {
      return json({ error: String(e) });
    }
  }

  if (action === "video_status") {
    try {
      const r = await timed(`https://api.ltx.io/v2/text-to-video/${encodeURIComponent(body.id)}`, {
        headers: { Authorization: `Bearer ${Deno.env.get("LTX_API_KEY")}` },
      });
      const j = await r.json();
      return json({ status: j.status, url: j.result?.video_url ?? null, error: j.error?.message ?? null });
    } catch (e) {
      return json({ status: "failed", error: String(e) });
    }
  }

  if (action === "tick") {
    if (room.status !== "playing") return json({ stage: 0 });
    const stage = stageFor(await fuseLeft(room.id), FUSE_MS);
    if (stage === 4) {
      await boom(room, body.typed || "");
      return json({ stage: 4 });
    }
    if (stage !== room.stage) await db.from("rooms").update({ stage }).eq("id", room.id);
    return json({ stage });
  }

  if (action === "submit") {
    if (room.status !== "playing" || !me || room.holder !== me.id) return json({ error: "Not your turn" }, 403);
    const word = firstWord(body.word);
    if (!word) return json({ ok: false });
    if ((await fuseLeft(room.id)) <= 0) {
      await boom(room, word);
      return json({ ok: false, boom: true });
    }
    // judge only accepted words; a boomed player's half-typed "last words" don't count
    const { data: ws } = await db.from("words").select("word").eq("room_id", room.id).eq("kind", "ok").order("id");
    const prob = await judge(room.question, ws!.map((w) => w.word).join(" "), word);
    const accepted = prob >= CUTOFF;
    await db.from("judgements").insert({ room_id: room.id, player_id: me.id, word, prob, accepted });
    if (!accepted) return json({ ok: false, prob });
    // re-check holder hasn't changed (tick may have exploded during judging)
    const { data: now } = await db.from("rooms").select("holder,status").eq("id", room.id).single();
    if (now!.holder !== me.id || now!.status !== "playing") return json({ ok: false, boom: true });
    await db.from("words").insert({ room_id: room.id, player_id: me.id, word });
    const { data: ps } = await db.from("players").select("id,seat,alive").eq("room_id", room.id);
    await db.from("rooms").update({ holder: nextAlive(ps!, me.id), stage: 1 }).eq("id", room.id);
    await setFuse(room.id);
    return json({ ok: true, prob });
  }

  return json({ error: "bad action" }, 400);
});
