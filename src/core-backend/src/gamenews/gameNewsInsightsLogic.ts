/**
 * The pure parts of the analysis of a game server (plugin 0.18+), no database here so they can be tested:
 *  - why players lose the connection: the timeouts grouped into outages and set against what the plugin saw at that moment
 *    (a freeze, a save, the network of the server, a ping that grew for everybody) — one verdict per outage;
 *  - the memory of the server over the days: how fast it grows between restarts, and the quietest hour for a daily restart;
 *  - the newcomers by week: how many came back the next days and after a week, how many left at once or without a character;
 *  - a player who loses the connection far more often than the others.
 */

export interface TimeoutRow { ts: number; nick: string; platform_id: string; ping: string; country: string }
export interface NoteRow { ts: number; kind: string; text: string }
export interface MetricRow { ts: number; worst_ms: number; mem_mb: number; players: number; freezes: number }
/** a poll of the panel itself (GameDig, from outside the game server): did it answer, and its ping */
export interface PollRow { ts: number; online: number; ping: number | null }

/** what the panel saw from outside around an outage */
export interface Outside {
  /** down: the server did not answer the panel either; slow: it answered with a ping far above the usual; ok: as usual */
  state: 'down' | 'slow' | 'ok';
  /** the worst ping of the panel around the outage, and the usual one of the hour before (ms) */
  ping: number | null;
  usual: number | null;
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const v = [...xs].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
};

/**
 * The polls of the panel around an outage (90 s before the first timeout to 60 s after the last) against the hour before.
 * null when the panel has no polls there (it was off, or the server is not polled).
 */
export function outsideOf(polls: PollRow[], from: number, to: number): Outside | null {
  const near = polls.filter((p) => p.ts >= from - 90_000 && p.ts <= to + 60_000);
  if (near.length === 0) return null;
  const before = polls.filter((p) => p.ts >= from - 3_600_000 && p.ts < from - 90_000 && p.online && p.ping != null).map((p) => p.ping as number);
  const usual = median(before);
  const pings = near.filter((p) => p.online && p.ping != null).map((p) => p.ping as number);
  const worst = pings.length ? Math.max(...pings) : null;
  if (near.some((p) => !p.online)) return { state: 'down', ping: worst, usual };
  if (worst != null && usual != null && worst >= usual * 2 + 50) return { state: 'slow', ping: worst, usual };
  return { state: 'ok', ping: worst, usual };
}

export type Verdict = 'save' | 'freeze' | 'net' | 'ping_all' | 'route' | 'player_ping' | 'player';
export interface Outage {
  from: number; to: number;
  players: { nick: string; country: string; ping: string }[];
  verdict: Verdict;
  /** what the plugin noted around it (the text of the notes) */
  notes: { ts: number; kind: string; text: string }[];
  /** the longest frame of the server around it, ms (-1: no points) */
  worstMs: number;
  /** what the panel saw from outside at that moment (null: no polls) */
  outside: Outside | null;
}

/** timeouts this close to each other are one outage */
export const OUTAGE_GAP_MS = 60_000;
/** what the plugin noted this long before the first timeout and after the last still belongs to the outage */
const BEFORE_MS = 90_000;
const AFTER_MS = 15_000;
/** a frame this long is a freeze that can drop the connection */
export const FREEZE_MS = 3000;

/** «обычно 48 мс, за 10 с до выхода 51 → 49 → 870 мс»: the ping grew before the departure (the last sample is far above the usual) */
export function pingGrew(ping: string): boolean {
  const usual = /обычно (\d+)/.exec(ping);
  const tail = /за 10 с до выхода ([\d →]+) мс/.exec(ping);
  if (!usual || !tail) return false;
  const last = tail[1].split('→').map((x) => Number(x.trim())).filter(Number.isFinite);
  const max = Math.max(...last);
  return max >= 2.5 * Number(usual[1]) && max >= 250;
}

export function outagesOf(timeouts: TimeoutRow[], notes: NoteRow[], metrics: MetricRow[], polls: PollRow[] = []): Outage[] {
  const list = [...timeouts].sort((a, b) => a.ts - b.ts);
  const groups: TimeoutRow[][] = [];
  for (const t of list) {
    const g = groups[groups.length - 1];
    if (g && t.ts - g[g.length - 1].ts <= OUTAGE_GAP_MS) g.push(t);
    else groups.push([t]);
  }
  return groups.map((g) => {
    const from = g[0].ts, to = g[g.length - 1].ts;
    const near = notes.filter((n) => n.ts >= from - BEFORE_MS && n.ts <= to + AFTER_MS).sort((a, b) => a.ts - b.ts);
    // a point of the plugin covers the time since the one before: the first points after the outage hold its longest frame
    const pts = metrics.filter((m) => m.ts >= from - 30_000 && m.ts <= to + 5 * 60_000);
    const worstMs = pts.length ? Math.max(...pts.map((m) => m.worst_ms)) : -1;
    const has = (re: RegExp, kind?: string) => near.some((n) => (!kind || n.kind === kind) && re.test(n.text));
    const froze = near.some((n) => n.kind === 'freeze') || has(/^ПРОЦЕСС СТОЯЛ/) || worstMs >= FREEZE_MS;
    const outside = outsideOf(polls, from, to);
    let verdict: Verdict;
    if (froze && near.some((n) => n.kind === 'save')) verdict = 'save';
    else if (froze) verdict = 'freeze';
    // the panel could not reach the server either (or the plugin saw its network go): the network of the server or the host
    else if (has(/^СЕТЬ СЕРВЕРА/) || (outside?.state === 'down' && g.length >= 2)) verdict = 'net';
    else if (has(/^ПИНГ ВЫРОС СРАЗУ/)) verdict = 'ping_all';
    else if (g.length >= 3) verdict = 'route';
    else if (g.some((t) => pingGrew(t.ping))) verdict = 'player_ping';
    else verdict = 'player';
    return { from, to, players: g.map((t) => ({ nick: t.nick || t.platform_id, country: t.country, ping: t.ping })), verdict, notes: near.map((n) => ({ ts: n.ts, kind: n.kind, text: n.text })), worstMs, outside };
  });
}

/** how many outages of each verdict */
export function verdictCounts(list: Outage[]): Record<Verdict, number> {
  const c: Record<Verdict, number> = { save: 0, freeze: 0, net: 0, ping_all: 0, route: 0, player_ping: 0, player: 0 };
  for (const o of list) c[o.verdict]++;
  return c;
}

// ---------- memory ----------

export interface MemoryTrend {
  nowMb: number | null;
  /** growth between restarts, MB per hour (null: not enough points) */
  perHourMb: number | null;
  /** the memory reached on average just before a restart, MB */
  peakMb: number | null;
  /** hours since the last restart (a drop of the memory or a pause of the points) */
  sinceRestartH: number | null;
  restarts: number;
  /** the hour (of the panel's zone) with the fewest players on average, and how many */
  quietHour: { hour: number; players: number } | null;
}

/** points split where the server restarted: the memory fell by a third, or no point for 10 minutes */
export function runsOf(points: MetricRow[]): MetricRow[][] {
  const runs: MetricRow[][] = [];
  for (const p of [...points].sort((a, b) => a.ts - b.ts)) {
    const run = runs[runs.length - 1];
    const prev = run?.[run.length - 1];
    if (!prev || p.ts - prev.ts > 10 * 60_000 || p.mem_mb < prev.mem_mb * 0.67) runs.push([p]);
    else run.push(p);
  }
  return runs;
}

/** the slope of the memory by least squares, MB per hour */
export function slopePerHour(run: MetricRow[]): number | null {
  if (run.length < 3) return null;
  const xs = run.map((p) => p.ts / 3_600_000), ys = run.map((p) => p.mem_mb);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den > 0 ? num / den : null;
}

export function memoryTrend(points: MetricRow[], hourOf: (ts: number) => number, now: number): MemoryTrend {
  const runs = runsOf(points);
  // the runs of at least two hours tell the growth; weighed by their length
  let w = 0, sum = 0;
  const peaks: number[] = [];
  for (const [i, r] of runs.entries()) {
    const span = (r[r.length - 1].ts - r[0].ts) / 3_600_000;
    const s = slopePerHour(r);
    if (span >= 2 && s != null) { sum += s * span; w += span; }
    if (i < runs.length - 1 && span >= 2) peaks.push(Math.max(...r.map((p) => p.mem_mb)));
  }
  const last = runs[runs.length - 1];
  const byHour = Array.from({ length: 24 }, () => ({ n: 0, sum: 0 }));
  for (const p of points) { const h = byHour[hourOf(p.ts)]; h.n++; h.sum += p.players; }
  const hours = byHour.map((h, hour) => ({ hour, players: h.n ? h.sum / h.n : Infinity })).filter((h) => Number.isFinite(h.players));
  const quiet = hours.length >= 12 ? hours.sort((a, b) => a.players - b.players || a.hour - b.hour)[0] : null;
  return {
    nowMb: last ? last[last.length - 1].mem_mb : null,
    perHourMb: w > 0 ? Math.round((sum / w) * 10) / 10 : null,
    peakMb: peaks.length ? Math.round(peaks.reduce((a, b) => a + b, 0) / peaks.length) : null,
    sinceRestartH: last ? Math.round(((now - last[0].ts) / 3_600_000) * 10) / 10 : null,
    restarts: Math.max(0, runs.length - 1),
    quietHour: quiet ? { hour: quiet.hour, players: Math.round(quiet.players * 10) / 10 } : null,
  };
}

// ---------- newcomers ----------

export interface ConnRow { ts: number; kind: string; platform_id: string; nick: string; minutes: number }
export interface Cohort {
  /** the first day of the week (local, YYYY-MM-DD) */
  week: string;
  newcomers: number;
  /** came again on one of the next two days */
  nextDays: number;
  /** came again 7 to 14 days after the first visit; null while that time has not passed for all of them */
  afterWeek: number | null;
  /** the first visit was shorter than 15 minutes */
  shortFirst: number;
  /** left without making a character (the departure has no nickname and there was no join) */
  noCharacter: number;
}

const DAY = 86_400_000;

/**
 * Newcomers by week. The journal keeps 30 days, so a player counts as new only when his first visit is at least `known` days after
 * the start of the journal (before that he may have played without being written).
 */
export function cohorts(rows: ConnRow[], weekOf: (ts: number) => string, now: number, known = 7): Cohort[] {
  const sorted = [...rows].sort((a, b) => a.ts - b.ts);
  if (sorted.length === 0) return [];
  const start = sorted[0].ts;
  const visits = new Map<string, number[]>();
  const firstLeave = new Map<string, ConnRow>();
  const nameless = new Map<string, ConnRow>();
  for (const r of sorted) {
    if (!r.platform_id) continue;
    if (r.kind === 'join') { const v = visits.get(r.platform_id) ?? []; v.push(r.ts); visits.set(r.platform_id, v); }
    else if (r.kind === 'leave') {
      if (!firstLeave.has(r.platform_id)) firstLeave.set(r.platform_id, r);
      // a departure with no join and no nickname before: he left in the character creation
      if (!r.nick && !visits.has(r.platform_id) && !nameless.has(r.platform_id)) nameless.set(r.platform_id, r);
    }
  }
  const out = new Map<string, Cohort>();
  const cohort = (ts: number) => {
    const w = weekOf(ts);
    let c = out.get(w);
    if (!c) { c = { week: w, newcomers: 0, nextDays: 0, afterWeek: 0, shortFirst: 0, noCharacter: 0 }; out.set(w, c); }
    return c;
  };
  for (const [id, r] of nameless) {
    if (r.ts - start < known * DAY || visits.has(id)) continue;
    cohort(r.ts).noCharacter++;
  }
  for (const [id, v] of visits) {
    const first = v[0];
    if (first - start < known * DAY) continue;
    const c = cohort(first);
    c.newcomers++;
    if (v.some((t) => t - first >= 12 * 3_600_000 && t - first <= 3 * DAY)) c.nextDays++;
    if (c.afterWeek != null) {
      if (now - first < 14 * DAY) c.afterWeek = null;
      else if (v.some((t) => t - first >= 7 * DAY && t - first <= 14 * DAY)) c.afterWeek++;
    }
    const leave = firstLeave.get(id);
    if (leave && leave.ts >= first && leave.minutes >= 0 && leave.minutes < 15) c.shortFirst++;
  }
  return [...out.values()].sort((a, b) => (a.week < b.week ? 1 : -1));
}

// ---------- a player who drops often ----------

export interface Dropper {
  platformId: string; nick: string; timeouts: number; today: number; country: string;
  /** the note of the ping of his last timeout */
  ping: string;
  /** the notes of the ping of all his timeouts, and their moments */
  pings: string[];
  times: number[];
  /** timeouts of an average player who had any departure */
  avg: number;
}

/**
 * Players with at least `least` timeouts in the period and at least three times the timeouts of an average player who had any
 * departure: their own connection, not the server (that would take everybody).
 */
export function droppers(leaves: { ts: number; platform_id: string; nick: string; reason: string; ping: string; country: string }[], dayStart: number, least = 5): Dropper[] {
  const per = new Map<string, Dropper & { leaves: number }>();
  for (const l of leaves) {
    if (!l.platform_id) continue;
    const p = per.get(l.platform_id) ?? { platformId: l.platform_id, nick: l.nick, timeouts: 0, today: 0, country: '', ping: '', pings: [], times: [], avg: 0, leaves: 0 };
    p.leaves++;
    if (l.nick) p.nick = l.nick;
    if (l.country) p.country = l.country;
    if (/^timeout/i.test(l.reason)) {
      p.timeouts++;
      p.times.push(l.ts);
      if (l.ts >= dayStart) p.today++;
      if (l.ping) { p.ping = l.ping; p.pings.push(l.ping); }
    }
    per.set(l.platform_id, p);
  }
  const all = [...per.values()];
  const avg = all.reduce((n, p) => n + p.timeouts, 0) / Math.max(1, all.length);
  return all.filter((p) => p.timeouts >= least && p.timeouts >= 3 * avg).sort((a, b) => b.timeouts - a.timeouts)
    .map(({ leaves: _l, ...p }) => ({ ...p, avg: Math.round(avg * 10) / 10 }));
}

const SERVER_SIDE: Verdict[] = ['save', 'freeze', 'net', 'ping_all', 'route'];

/**
 * What the drops of a player most likely are, by what the server saw and how his ping behaved before them:
 * the server (most of his drops came with trouble of the server), a ping that grew (an unstable connection of the player),
 * or a ping low and even until the cut (the connection was good: the game of the player hung or closed, his network switched).
 */
export function dropConclusion(c: Record<Verdict, number>, pings: string[]): { kind: 'server' | 'unstable' | 'sudden'; text: string } {
  const all = Object.values(c).reduce((a, b) => a + b, 0);
  const server = SERVER_SIDE.reduce((n, v) => n + c[v], 0);
  if (all > 0 && server * 2 >= all) {
    return { kind: 'server', text: '🖥️ Большая часть его обрывов совпала с проблемами сервера или сети хостера — дело не в игроке.' };
  }
  if (pings.some(pingGrew)) {
    return { kind: 'unstable', text: '📉 Перед обрывами пинг резко рос — нестабильный интернет игрока: Wi-Fi, мобильная сеть или перегруженный канал.' };
  }
  const usual = usualPing(pings);
  return {
    kind: 'sudden',
    text: usual != null && usual <= 30
      ? '✂️ Пинг низкий и ровный до самого обрыва: связь была хорошей, обрыв внезапный. Похоже на вылет или зависание игры у игрока, переключение его сети или блокировку у провайдера — спросите игрока, что он видит в этот момент.'
      : '✂️ Пинг ровный до самого обрыва: связь обрывается внезапно, без ухудшения — вылет игры, переключение сети или провайдер игрока.',
  };
}

/** «обычно 6 мс → перед обрывом 5 мс» from the notes of the ping */
export function pingSummary(pings: string[]): string {
  const usual = usualPing(pings);
  if (usual == null) return '';
  const last = pings.length ? /за 10 с до выхода ([\d →]+) мс/.exec(pings[pings.length - 1])?.[1] : undefined;
  const end = last ? Number(last.split('→').pop()!.trim()) : null;
  const grew = pings.some(pingGrew);
  return `обычно **${usual} мс**${end != null ? ` → перед обрывом ${end} мс` : ''}${grew ? ' · 📈 рос перед обрывами' : ' · ровный'}`;
}

/** the hours of the drops, most first: «`20:00` ×3 · `14:00` ×2» */
export function dropHours(times: number[], hourOf: (ts: number) => number): string {
  const by = new Map<number, number>();
  for (const t of times) by.set(hourOf(t), (by.get(hourOf(t)) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3).map(([h, n]) => `\`${String(h).padStart(2, '0')}:00\` ×${n}`).join(' · ');
}

// ---------- words ----------

/** the verdicts in short words with an emoji, most «server» first (the daily summary of Discord) */
export const VERDICT_WORDS: [Verdict, string][] = [
  ['save', '💾 замирание при сохранении'],
  ['freeze', '🧊 замирание сервера'],
  ['net', '🌐 сеть сервера'],
  ['ping_all', '📶 пинг вырос у всех'],
  ['route', '📡 сеть хостера'],
  ['player_ping', '📉 связь игрока ухудшилась'],
  ['player', '👤 одиночный обрыв'],
];

/** «💾 замирание при сохранении 1 · 👤 одиночный обрыв 6»; '' when there were none */
export function causesLine(c: Record<Verdict, number>): string {
  return VERDICT_WORDS.filter(([v]) => c[v] > 0).map(([v, w]) => `${w} ${c[v]}`).join(' · ');
}

/** the usual ping of a player from the notes of his departures («обычно 48 мс, …»): the median, or null */
export function usualPing(pings: string[]): number | null {
  const ms = pings.map((p) => /обычно (\d+)/.exec(p)?.[1]).filter((x): x is string => !!x).map(Number).sort((a, b) => a - b);
  if (ms.length === 0) return null;
  const m = ms.length >> 1;
  return ms.length % 2 ? ms[m] : Math.round((ms[m - 1] + ms[m]) / 2);
}
