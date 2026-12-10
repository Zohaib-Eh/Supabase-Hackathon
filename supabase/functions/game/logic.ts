export const FUSE_MS = 10000;
export const CUTOFF = 0.5; // coherent 0.72-0.94, word salad/gibberish 0.01-0.03
export const MIN_PLAYERS = 3;

type Seat = { id: string; seat: number; alive: boolean };

export function nextAlive(players: Seat[], currentId: string): string {
  const s = [...players].sort((a, b) => a.seat - b.seat);
  const i = s.findIndex((p) => p.id === currentId);
  for (let k = 1; k <= s.length; k++) {
    const p = s[(i + k) % s.length];
    if (p.alive) return p.id;
  }
  return currentId;
}

// 4 = boom. Stages hide the exact time left.
export function stageFor(msLeft: number, fuseMs: number): number {
  if (msLeft <= 0) return 4;
  const f = msLeft / fuseMs;
  return f > 0.6 ? 1 : f > 0.25 ? 2 : 3;
}

export function firstWord(s: string): string {
  return (s || "").trim().split(/\s+/)[0].slice(0, 30);
}
