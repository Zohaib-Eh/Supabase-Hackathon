import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";

// Public values (anon key is safe in the browser; RLS blocks writes).
export const SUPABASE_URL = "https://qqeevqtxvmdrgnultqah.supabase.co";
const ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFxZWV2cXR4dm1kcmdudWx0cWFoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5MjU1ODQsImV4cCI6MjExMjUwMTU4NH0.C7od6RVZuA_rf6CrbkwUIhP_pU7zVq45ToVJndgKhOI";

// sessionStorage: each tab = its own anonymous player (handy for testing).
export const sb = createClient(SUPABASE_URL, ANON_KEY, { auth: { storage: sessionStorage } });

export async function signIn() {
  const { data } = await sb.auth.getSession();
  if (data.session) return data.session.user;
  const { data: d, error } = await sb.auth.signInAnonymously();
  if (error) throw error;
  return d.user;
}

export async function call(action, body = {}) {
  const { data, error } = await sb.functions.invoke("game", { body: { action, ...body } });
  if (error) {
    try { return await error.context.json(); } catch { return { error: error.message }; }
  }
  return data;
}

export async function loadState(room_id) {
  const [r, p, w] = await Promise.all([
    sb.from("rooms").select().eq("id", room_id).single(),
    sb.from("players").select().eq("room_id", room_id).order("seat"),
    sb.from("words").select().eq("room_id", room_id).order("id"),
  ]);
  return { room: r.data, players: p.data || [], words: w.data || [] };
}

// Calls onChange whenever room/players/words change. Returns the channel (broadcast + presence).
export function subscribe(room_id, onChange) {
  const f = `room_id=eq.${room_id}`;
  sb.channel(`db:${room_id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `id=eq.${room_id}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: f }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "words", filter: f }, onChange)
    .subscribe();
  return sb.channel(`room:${room_id}`, { config: { broadcast: { self: false }, presence: { key: crypto.randomUUID() } } });
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
