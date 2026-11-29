/**
 * The analysis of a game server for the panel (plugin 0.18+), on top of what is already kept — the journal of joins and departures,
 * the notes of the plugin (freezes, saves, the network) and the points of its state (memory, frames):
 *  - GET /api/game-news/outages — why players lost the connection: the outages with a verdict, and the lanes of a timeline;
 *  - GET /api/game-news/memory — how fast the memory grows between restarts, the quietest hour, the restarts already set;
 *  - GET /api/game-news/newcomers — the newcomers by week and how many came back;
 *  - a player who loses the connection far more often than the others is told to the service channel (once a week per player).
 * The pure parts are in gameNewsInsightsLogic.ts.
 */
import type { Express, RequestHandler } from 'express';
import { db, getSetting } from '../db.js';
import { systemTarget } from '../alerts/alertRoute.js';
import { alertSettings, enqueueAlert } from '../alerts/alerts.js';
import { localParts, zonedTime } from '../admin/localTime.js';
import { VERDICT_WORDS, cohorts, dropConclusion, dropHours, droppers, memoryTrend, outagesOf, pingSummary, usualPing, verdictCounts, type ConnRow, type MetricRow, type NoteRow, type PollRow, type TimeoutRow, type Verdict } from './gameNewsInsightsLogic.js';
import { panelTz, serverLabel } from './gameNewsVars.js';
import { countryLabel } from '../monitoring/geo.js';
import { publicBase } from '../admin/site.js';

const H = 3_600_000;
const DAY = 24 * H;

db.exec(`
CREATE TABLE IF NOT EXISTS player_drop_alerts (
  platform_id TEXT NOT NULL,
  server_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (platform_id, server_id)
);
`);

const serverOf = (q: unknown): number => {
  const n = Number(q);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

/** what is kept about a server between `from` and `to`: its timeouts, the notes of the plugin around them and its points */
function sourcesOf(serverId: number, from: number, to: number): { timeouts: TimeoutRow[]; notes: NoteRow[]; metrics: MetricRow[]; polls: PollRow[] } {
  const timeouts = db.prepare("SELECT ts, nick, platform_id, ping, country FROM game_connections WHERE server_id = ? AND kind = 'leave' AND reason LIKE 'Timeout%' AND ts >= ? AND ts < ? ORDER BY ts").all(serverId, from, to) as TimeoutRow[];
  let notes: NoteRow[] = [];
  try {
    notes = db.prepare("SELECT ts, kind, text FROM game_plugin_log WHERE server_id = ? AND ts >= ? AND ts < ? AND kind IN ('freeze', 'save', 'net', 'ping', 'mass') ORDER BY ts").all(serverId, from - 5 * 60_000, to + 60_000) as NoteRow[];
  } catch { /* an older panel without the journal of the plugin */ }
  let metrics: MetricRow[] = [];
  try {
    metrics = db.prepare('SELECT ts, worst_ms, mem_mb, players, freezes FROM server_metrics WHERE server_id = ? AND ts >= ? AND ts < ? ORDER BY ts').all(serverId, from, to + 6 * 60_000) as MetricRow[];
  } catch { /* no points */ }
  // the polls of the panel itself (from outside), an hour before for the usual ping; only while there are timeouts to look at
  let polls: PollRow[] = [];
  if (timeouts.length) {
    try {
      polls = db.prepare('SELECT ts, online, ping FROM history WHERE server_id = ? AND ts >= ? AND ts < ? AND maint = 0 ORDER BY ts').all(serverId, from - 3_600_000, to + 120_000) as PollRow[];
    } catch { /* an older database */ }
  }
  return { timeouts, notes, metrics, polls };
}

/** the verdicts of the outages of a server in a period (the daily summary) */
export function causesOf(serverId: number, from: number, to: number): Record<Verdict, number> {
  const s = sourcesOf(serverId, from, to);
  return verdictCounts(outagesOf(s.timeouts, s.notes, s.metrics, s.polls));
}

export function outagesReport(serverId: number, hours: number, now = Date.now()) {
  const from = now - hours * H;
  const { timeouts, notes, metrics, polls } = sourcesOf(serverId, from, now + 1);
  const list = outagesOf(timeouts, notes, metrics, polls);
  // a lane of the timeline: one mark per note; the players of the plugin, at most 300 points
  const step = Math.max(1, Math.ceil(metrics.length / 300));
  return {
    from, to: now,
    outages: list.slice(-100).reverse(),
    counts: verdictCounts(list),
    timeouts: timeouts.length,
    lanes: {
      timeouts: timeouts.map((t) => t.ts),
      freezes: notes.filter((n) => n.kind === 'freeze' || /^ПРОЦЕСС СТОЯЛ/.test(n.text)).map((n) => n.ts),
      saves: notes.filter((n) => n.kind === 'save').map((n) => n.ts),
      net: notes.filter((n) => /^СЕТЬ СЕРВЕРА|^ПИНГ ВЫРОС СРАЗУ/.test(n.text)).map((n) => n.ts),
    },
    players: metrics.filter((_, i) => i % step === 0).map((m) => [m.ts, m.players] as const),
  };
}

export function memoryReport(serverId: number, now = Date.now()) {
  let points: MetricRow[] = [];
  try {
    points = db.prepare('SELECT ts, worst_ms, mem_mb, players, freezes FROM server_metrics WHERE server_id = ? AND ts >= ? ORDER BY ts').all(serverId, now - 7 * DAY) as MetricRow[];
  } catch { /* no points */ }
  const zone = panelTz();
  let schedule: string[] = [];
  try {
    schedule = (db.prepare('SELECT time FROM game_restart_schedule WHERE enabled = 1 AND server_id = ? ORDER BY time').all(serverId) as { time: string }[]).map((r) => r.time);
  } catch { /* no schedule */ }
  return { ...memoryTrend(points, (ts) => localParts(ts, zone).hour, now), points: points.length, schedule };
}

/** the local Monday of a moment, YYYY-MM-DD */
export function weekOf(ts: number, zone: string): string {
  const p = localParts(ts, zone);
  return localParts(zonedTime(p.day, 12 * 60, zone) - p.dow * DAY, zone).day;
}

export function newcomersReport(serverId: number, now = Date.now()) {
  const rows = db.prepare('SELECT ts, kind, platform_id, nick, minutes FROM game_connections WHERE server_id = ? ORDER BY ts').all(serverId) as ConnRow[];
  const zone = panelTz();
  const first = rows[0]?.ts ?? now;
  return { cohorts: cohorts(rows, (ts) => weekOf(ts, zone), now).slice(0, 4), journalDays: Math.floor((now - first) / DAY) };
}

export const dropAlertsOn = (): boolean => getSetting('gn_alert_drops') !== '0';

/**
 * After timeouts came: a player with 5+ timeouts in 7 days, three times an average player, is told to the service channel — once a
 * week per player and server. Returns the players told.
 */
/**
 * The players found are held for two minutes before the message: the plugin sends the departures in batches a few seconds apart,
 * and the players of one evening should come as one card, not a row of cards. One player: his own card; several: one card.
 */
const HOLD_MS = 2 * 60_000;
const held = new Map<number, { list: ReturnType<typeof droppers>; timer: NodeJS.Timeout }>();

function holdDrops(serverId: number, list: ReturnType<typeof droppers>): void {
  const h = held.get(serverId);
  if (h) {
    for (const p of list) if (!h.list.some((x) => x.platformId === p.platformId)) h.list.push(p);
    return;
  }
  const timer = setTimeout(() => sendDrops(serverId), HOLD_MS);
  timer.unref?.();
  held.set(serverId, { list: [...list], timer });
}

/** sends what is held for a server now (the timer, or a test) */
export function sendDrops(serverId: number, now = Date.now()): number {
  const h = held.get(serverId);
  if (!h) return 0;
  clearTimeout(h.timer);
  held.delete(serverId);
  try {
    enqueueAlert('update', serverLabel(serverId), h.list.length === 1 ? dropMessage(serverId, h.list[0], now) : dropsMessage(serverId, h.list, now));
  } catch { /* an alert must not stop the journal */ }
  return h.list.length;
}

export function checkDroppers(serverId: number, now = Date.now()): string[] {
  if (!dropAlertsOn()) return [];
  const leaves = db.prepare("SELECT ts, platform_id, nick, reason, ping, country FROM game_connections WHERE server_id = ? AND kind = 'leave' AND ts >= ?").all(serverId, now - 7 * DAY) as
    { ts: number; platform_id: string; nick: string; reason: string; ping: string; country: string }[];
  const told: string[] = [];
  const target = systemTarget(alertSettings());
  const fresh: ReturnType<typeof droppers> = [];
  for (const p of droppers(leaves, now - DAY)) {
    const last = db.prepare('SELECT at FROM player_drop_alerts WHERE platform_id = ? AND server_id = ?').get(p.platformId, serverId) as { at: number } | undefined;
    if (last && now - last.at < 7 * DAY) continue;
    db.prepare('INSERT INTO player_drop_alerts (platform_id, server_id, at) VALUES (?, ?, ?) ON CONFLICT(platform_id, server_id) DO UPDATE SET at = excluded.at').run(p.platformId, serverId, now);
    told.push(p.nick || p.platformId);
    fresh.push(p);
  }
  if (target && fresh.length) holdDrops(serverId, fresh);
  db.prepare('DELETE FROM player_drop_alerts WHERE at < ?').run(now - 30 * DAY);
  return told;
}

/**
 * The connection of one player over 7 days (the card of the player): his country and usual ping, his timeouts against an average player
 * of the same servers, and the verdicts of the outages he was in.
 */
export function playerReport(nick: string, now = Date.now()) {
  const from = now - 7 * DAY;
  const mine = db.prepare("SELECT server_id, ts, kind, platform_id, reason, ping, country FROM game_connections WHERE ulower(nick) = ulower(?) AND ts >= ? ORDER BY ts").all(nick, from) as
    { server_id: number; ts: number; kind: string; platform_id: string; reason: string; ping: string; country: string }[];
  const leaves = mine.filter((r) => r.kind === 'leave');
  const timeouts = leaves.filter((r) => /^timeout/i.test(r.reason));
  const servers = [...new Set(mine.map((r) => r.server_id))];
  // an average player of the same servers: timeouts per player who left at least once
  let avg = 0;
  if (servers.length) {
    const r = db.prepare(`SELECT COUNT(DISTINCT platform_id) AS p, SUM(CASE WHEN reason LIKE 'Timeout%' THEN 1 ELSE 0 END) AS t FROM game_connections WHERE kind = 'leave' AND ts >= ? AND server_id IN (${servers.map(() => '?').join(',')})`).get(from, ...servers) as { p: number; t: number | null };
    avg = r.p > 0 ? Math.round(((r.t ?? 0) / r.p) * 10) / 10 : 0;
  }
  const causes = verdictCounts([]);
  for (const sid of servers) {
    const s = sourcesOf(sid, from, now + 1);
    for (const o of outagesOf(s.timeouts, s.notes, s.metrics, s.polls)) {
      if (timeouts.some((t) => t.server_id === sid && t.ts >= o.from && t.ts <= o.to)) causes[o.verdict]++;
    }
  }
  const country = [...mine].reverse().find((r) => r.country)?.country ?? '';
  return { country, ping: usualPing(leaves.map((r) => r.ping)), leaves: leaves.length, timeouts: timeouts.length, avgTimeouts: avg, causes };
}

/**
 * The message about a player who drops often: what it most likely is (the conclusion first), then the figures as fields — his drops
 * against an average player, country, ping, the hours, the causes of his drops — and a button to his card on the site.
 */
type Dropped = ReturnType<typeof droppers>[number];

/** the outages of the server over 7 days (once for all the players of a message) */
function weekOutages(serverId: number, now: number) {
  try {
    const s = sourcesOf(serverId, now - 7 * DAY, now + 1);
    return outagesOf(s.timeouts, s.notes, s.metrics, s.polls);
  } catch {
    return [];
  }
}

/** what is said about one player: the verdicts of the outages that took him, the conclusion, his ping and hours */
function dropFacts(p: Dropped, outages: ReturnType<typeof outagesOf>) {
  const causes = verdictCounts([]);
  for (const o of outages) if (p.times.some((t) => t >= o.from && t <= o.to)) causes[o.verdict]++;
  const zone = panelTz();
  return {
    causes,
    verdict: dropConclusion(causes, p.pings),
    why: VERDICT_WORDS.filter(([v]) => causes[v] > 0).map(([v, w]) => `${w} ×${causes[v]}`).join('\n'),
    ping: pingSummary(p.pings),
    hours: dropHours(p.times, (ts) => localParts(ts, zone).hour),
    usual: usualPing(p.pings),
  };
}

export function dropMessage(serverId: number, p: Dropped, now = Date.now()) {
  const name = serverLabel(serverId);
  const { verdict, why, ping, hours } = dropFacts(p, weekOutages(serverId, now));
  const fields = [
    { name: '⏱️ Обрывы за 7 дней', value: `**${p.timeouts}**${p.today ? ` · за сутки ${p.today}` : ''}`, inline: true },
    { name: '📊 У среднего игрока', value: String(p.avg).replace('.', ','), inline: true },
    ...(p.country ? [{ name: '🌍 Страна', value: countryLabel(p.country), inline: true }] : []),
    ...(ping ? [{ name: '📶 Пинг', value: ping, inline: false }] : []),
    ...(hours ? [{ name: '🕐 Когда обрывается', value: hours, inline: false }] : []),
    ...(why ? [{ name: '🔍 Причины обрывов', value: why, inline: false }] : []),
  ];
  const base = publicBase();
  const nick = p.nick || p.platformId;
  return {
    content: '', mention: 'none' as const,
    ...(base && p.nick ? { actions: [{ label: '🪪 Карточка игрока', url: `${base}/player/${encodeURIComponent(p.nick)}` }] } : {}),
    embed: {
      title: `📶 Частые обрывы · ${nick}`,
      description: `🖥️ Сервер **${name}**\n\n💡 ${verdict.text.replace(/^\S+\s/, '')}`,
      fields,
      // red: many or many today; amber: a few; grey-blue: the server is to blame, not the player
      color: verdict.kind === 'server' ? 0x5865f2 : p.timeouts >= 10 || p.today >= 5 ? 0xed4245 : 0xf5b01e,
      timestamp: new Date(now).toISOString(),
    },
  };
}

const VERDICT_SHORT = { server: '🖥️ сервер', unstable: '📉 нестабильный интернет', sudden: '✂️ внезапный обрыв' } as const;

/**
 * Several players who drop often, found at once: one card — a line for each (drops, country, ping, what it most likely is), a short
 * reading of the whole, and a button to the card of each (up to five).
 */
export function dropsMessage(serverId: number, list: Dropped[], now = Date.now()) {
  const name = serverLabel(serverId);
  const outages = weekOutages(serverId, now);
  const rows = list.slice(0, 15).map((p) => ({ p, f: dropFacts(p, outages) }));
  const lines = rows.map(({ p, f }) => {
    const flag = p.country ? `${countryLabel(p.country).split(' ')[0]} ` : '';
    const ping = f.usual != null ? ` · 📶 ${f.usual} мс` : '';
    return `${flag}**${p.nick || p.platformId}** — ⏱️ **${p.timeouts}**${p.today ? ` (за сутки ${p.today})` : ''}${ping} · ${VERDICT_SHORT[f.verdict.kind]}`;
  });
  if (list.length > rows.length) lines.push(`…и ещё ${list.length - rows.length}`);
  const kinds = rows.map((r) => r.f.verdict.kind);
  const count = (k: 'server' | 'unstable' | 'sudden') => kinds.filter((x) => x === k).length;
  // the reading of the whole: when most of them point at the server, it is the server, whatever each one looks like
  const whole = count('server') * 2 >= kinds.length
    ? '🖥️ У большинства обрывы совпали с проблемами сервера или сети хостера — смотрите «Почему вылетают игроки».'
    : count('sudden') >= count('unstable')
      ? '✂️ У большинства связь была хорошей до самого обрыва — похоже на вылеты игры или сеть самих игроков, а не на сервер.'
      : '📉 У большинства пинг рос перед обрывами — нестабильный интернет игроков.';
  const base = publicBase();
  const avg = list[0]?.avg ?? 0;
  return {
    content: '', mention: 'none' as const,
    ...(base ? { actions: rows.filter((r) => r.p.nick).slice(0, 5).map((r) => ({ label: `🪪 ${r.p.nick}`.slice(0, 80), url: `${base}/player/${encodeURIComponent(r.p.nick)}` })) } : {}),
    embed: {
      title: `📶 Частые обрывы · ${list.length} ${list.length < 5 ? 'игрока' : 'игроков'}`,
      description: `🖥️ Сервер **${name}**\n\n${lines.join('\n')}\n\n💡 ${whole.replace(/^\S+\s/, '')}\n📊 У среднего игрока за 7 дней ${String(avg).replace('.', ',')} обрыва`,
      color: count('server') * 2 >= kinds.length ? 0x5865f2 : list.some((p) => p.timeouts >= 10 || p.today >= 5) ? 0xed4245 : 0xf5b01e,
      timestamp: new Date(now).toISOString(),
    },
  };
}

export function registerGameNewsInsights({ app, admin }: { app: Express; admin: RequestHandler }): void {
  app.get('/api/game-news/outages', admin, (req, res) => {
    const server = serverOf(req.query.server);
    if (!server) return res.status(400).json({ error: 'Проверьте поля' });
    const hours = Math.min(14 * 24, Math.max(1, Number(req.query.hours) || 24));
    res.json(outagesReport(server, hours));
  });
  app.get('/api/game-news/memory', admin, (req, res) => {
    const server = serverOf(req.query.server);
    if (!server) return res.status(400).json({ error: 'Проверьте поля' });
    res.json(memoryReport(server));
  });
  app.get('/api/game-news/player-connection', admin, (req, res) => {
    const nick = String(req.query.player ?? '').trim().slice(0, 100);
    if (!nick) return res.status(400).json({ error: 'Проверьте поля' });
    res.json(playerReport(nick));
  });
  app.get('/api/game-news/newcomers', admin, (req, res) => {
    const server = serverOf(req.query.server);
    if (!server) return res.status(400).json({ error: 'Проверьте поля' });
    res.json(newcomersReport(server));
  });
}
