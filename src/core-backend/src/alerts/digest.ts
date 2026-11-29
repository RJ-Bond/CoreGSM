/**
 * Weekly digest: once a week (the weekday and hour of the panel's time zone are set in the panel) the bot posts a
 * summary of the last seven days to the alerts channel or a channel of its own: players, peak, hours played,
 * availability and outages of every server, the top players, and the change against the week before. The picture
 * is drawn here (skia, like the server cards) and served at a signed address so that Discord can fetch it even
 * when the panel is private.
 */
import { COLORS } from '../discord/palette.js';
import crypto from 'node:crypto';
import skia from 'skia-canvas';
import type { Express, RequestHandler } from 'express';
import { z } from 'zod';
import { alertSettings, enqueueAlert } from './alerts.js';
import { JWT_SECRET } from '../config.js';
import { db, EFFECTIVE_NAME, getSetting, setSetting } from '../db.js';
import { SERVER_ORDER } from '../monitoring/serverData.js';
import { incidentsSince } from './incidents.js';
import { avatarColor, initialOf } from '../images/cardLogic.js';
import { busiestDay, busyWindow, changePct, dailyPeaks, sparkPoints, splitServers, stripCommonPrefix, trendText, uptimeBar, weekEvents, windowText, type WeekEvent, wrapName } from './digestLogic.js';
import { localParts } from '../admin/localTime.js';
import { brand, emberLook, publicBase } from '../admin/site.js';
import { param } from '../http.js';
import { log } from '../logger.js';

const { Canvas } = skia;
const DAY = 86_400_000;
const WEEK = 7 * DAY;

export const digestSettings = () => ({
  enabled: getSetting('digest_enabled') === '1',
  channelId: getSetting('digest_channel') ?? '',
  weekday: Math.min(6, Math.max(0, Number(getSetting('digest_weekday') ?? 0) || 0)), // 0 = Monday
  hour: Math.min(23, Math.max(0, Number(getSetting('digest_hour') ?? 10) || 0)),
  lastSent: Number(getSetting('digest_last_sent')) || 0,
  theme: (getSetting('digest_theme') === 'light' ? 'light' : 'dark') as DigestTheme,
});

const tz = () => getSetting('timezone') || process.env.TZ || 'Europe/Moscow';

export interface DigestServer {
  id: number; name: string; game: string; players: number; prevPlayers: number; peak: number; peakAt: number | null;
  hours: number; uptime: number | null; incidents: number; downMinutes: number;
  /** the highest online of each of the seven days (oldest first), for the small chart in the picture */
  daily: number[];
}
export interface Digest {
  from: number; to: number;
  totals: { players: number; prevPlayers: number; peak: number; peakAt: number | null; peakServer: string | null; hours: number; prevHours: number; uptime: number | null; incidents: number; newPlayers: number };
  days: { day: string; players: number }[];
  servers: DigestServer[];
  top: { name: string; hours: number }[];
  /** up to three lines under the picture: the record, the longest outage, new players */
  events: WeekEvent[];
  /** the busiest three hours of the day (local), by the average online of the week: «the best time to join» */
  bestTime?: { from: number; to: number; avg: number } | null;
  /** the newcomer of the week who played the most */
  rookie?: { name: string; hours: number } | null;
}

/** the summary of the seven days that end at `to` */
export function buildDigest(to = Date.now()): Digest {
  const from = to - WEEK;
  const prevFrom = from - WEEK;
  const servers = db.prepare(`SELECT s.id, ${EFFECTIVE_NAME} AS name, s.game FROM servers s LEFT JOIN status st ON st.server_id = s.id ORDER BY ${SERVER_ORDER}`).all() as { id: number; name: string; game: string }[];
  const visits = db
    .prepare('SELECT server_id AS s, ulower(name) AS k, name, joined_at AS j, COALESCE(left_at, ?) AS l FROM player_sessions WHERE COALESCE(left_at, ?) > ? AND joined_at < ?')
    .all(to, to, prevFrom, to) as { s: number; k: string; name: string; j: number; l: number }[];
  const firstSeen = new Map((db.prepare('SELECT ulower(name) AS k, MIN(joined_at) AS t FROM player_sessions GROUP BY k').all() as { k: string; t: number }[]).map((r) => [r.k, r.t]));
  const clip = (j: number, l: number, a: number, b: number) => Math.max(0, Math.min(l, b) - Math.max(j, a)) / 3600_000;
  const incidents = incidentsSince(from, undefined, to).filter((i) => !i.planned);
  const tzName = tz();
  const days = Array.from({ length: 7 }, (_, i) => localParts(from + (i + 0.5) * DAY, tzName).day);
  const dayOf = (ts: number) => localParts(ts, tzName).day;
  const hist = db.prepare('SELECT ts, players FROM history WHERE server_id = ? AND ts > ? AND ts <= ?');

  const perServer: DigestServer[] = servers.map((sv) => {
    const mine = visits.filter((v) => v.s === sv.id);
    const cur = mine.filter((v) => v.l > from);
    const prev = mine.filter((v) => v.j < from);
    const peak = db.prepare('SELECT players, ts FROM history WHERE server_id = ? AND ts > ? AND ts <= ? ORDER BY players DESC, ts DESC LIMIT 1').get(sv.id, from, to) as { players: number; ts: number } | undefined;
    const up = db.prepare('SELECT SUM(up) AS u, SUM(total) AS t FROM uptime_daily WHERE server_id = ? AND day >= ?').get(sv.id, new Date(from).toISOString().slice(0, 10)) as { u: number | null; t: number | null };
    const inc = incidents.filter((i) => i.serverId === sv.id);
    return {
      id: sv.id,
      name: sv.name,
      game: sv.game,
      players: new Set(cur.map((v) => v.k)).size,
      prevPlayers: new Set(prev.map((v) => v.k)).size,
      peak: peak?.players ?? 0,
      peakAt: peak?.ts ?? null,
      hours: Math.round(cur.reduce((n, v) => n + clip(v.j, v.l, from, to), 0)),
      uptime: up.t ? Math.round((up.u! / up.t) * 1000) / 10 : null,
      incidents: inc.length,
      daily: dailyPeaks(hist.all(sv.id, from, to) as { ts: number; players: number }[], days, dayOf),
      downMinutes: inc.reduce((n, i) => n + Math.round((Math.min(i.end ?? to, to) - Math.max(i.start, from)) / 60_000), 0),
    };
  });

  const cur = visits.filter((v) => v.l > from);
  const prev = visits.filter((v) => v.j < from);
  const byDay = new Map(days.map((d) => [d, new Set<string>()]));
  for (const v of cur) byDay.get(localParts(Math.max(v.j, from), tzName).day)?.add(v.k);
  const per = new Map<string, { name: string; hours: number }>();
  for (const v of cur) {
    const p = per.get(v.k) ?? { name: v.name, hours: 0 };
    p.hours += clip(v.j, v.l, from, to);
    per.set(v.k, p);
  }
  const best = [...perServer].sort((a, b) => b.peak - a.peak)[0];
  // the average online of each local hour of the week, summed over the servers
  const hourAvg = Array<number>(24).fill(0);
  for (const sv of servers) {
    const acc = Array.from({ length: 24 }, () => ({ n: 0, sum: 0 }));
    for (const r of hist.all(sv.id, from, to) as { ts: number; players: number }[]) { const a = acc[localParts(r.ts, tzName).hour]; a.n++; a.sum += r.players; }
    acc.forEach((a, h) => { if (a.n) hourAvg[h] += a.sum / a.n; });
  }
  const rookie = [...per.entries()].filter(([k]) => (firstSeen.get(k) ?? 0) > from).map(([, p]) => p).sort((a, b) => b.hours - a.hours)[0];
  const ups = perServer.map((s) => s.uptime).filter((v): v is number => v != null);
  return {
    from,
    to,
    totals: {
      players: new Set(cur.map((v) => v.k)).size,
      prevPlayers: new Set(prev.map((v) => v.k)).size,
      peak: best?.peak ?? 0,
      peakAt: best?.peakAt ?? null,
      peakServer: best && best.peak > 0 ? best.name : null,
      hours: Math.round(cur.reduce((n, v) => n + clip(v.j, v.l, from, to), 0)),
      prevHours: Math.round(prev.reduce((n, v) => n + clip(v.j, v.l, prevFrom, from), 0)),
      uptime: ups.length ? Math.round((ups.reduce((a, b) => a + b, 0) / ups.length) * 10) / 10 : null,
      incidents: incidents.length,
      newPlayers: new Set(cur.filter((v) => (firstSeen.get(v.k) ?? 0) > from).map((v) => v.k)).size,
    },
    days: days.map((day) => ({ day, players: byDay.get(day)?.size ?? 0 })),
    servers: perServer,
    events: weekEvents({
      peak: best?.peak ?? 0,
      peakWhen: best?.peakAt ? new Date(best.peakAt).toLocaleString('ru-RU', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: tzName }).replace(',', '') : '',
      worst: (() => {
        const w = [...incidents].sort((a, b) => b.minutes - a.minutes)[0];
        return w ? { minutes: w.minutes, server: servers.find((x) => x.id === w.serverId)?.name ?? '' } : null;
      })(),
      newPlayers: new Set(cur.filter((v) => (firstSeen.get(v.k) ?? 0) > from).map((v) => v.k)).size,
    }),
    top: [...per.values()].sort((a, b) => b.hours - a.hours).slice(0, 5).map((p) => ({ name: p.name, hours: Math.round(p.hours * 10) / 10 })),
    bestTime: busyWindow(hourAvg),
    rookie: rookie && rookie.hours >= 1 ? { name: rookie.name, hours: Math.round(rookie.hours) } : null,
  };
}

const delta = changePct;
const deltaText = (d: number | null) => (d == null ? '' : d === 0 ? ' (как неделей раньше)' : ` (${d > 0 ? '+' : '−'}${Math.abs(d)}% к прошлой неделе)`);
const dateRu = (t: number) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: tz() });

// ---------- the picture ----------

export type DigestTheme = 'dark' | 'light';
const PALETTES: Record<DigestTheme, { bgA: string; bgB: string; ink: string; ink2: string; ink3: string; ink4: string; card: string; ok: string; bad: string; warn: string; glow: string }> = {
  dark: { bgA: '#15122b', bgB: '#0b0a16', ink: '#ffffff', ink2: 'rgba(255,255,255,.75)', ink3: 'rgba(255,255,255,.6)', ink4: 'rgba(255,255,255,.45)', card: 'rgba(255,255,255,.07)', ok: '#7ee2a8', bad: '#ff8a8a', warn: '#ffd27a', glow: '88' },
  light: { bgA: '#f7f5ff', bgB: '#e6e3f6', ink: '#17142b', ink2: 'rgba(23,20,43,.78)', ink3: 'rgba(23,20,43,.62)', ink4: 'rgba(23,20,43,.5)', card: 'rgba(23,20,43,.06)', ok: '#0f7a52', bad: '#c0392b', warn: '#946200', glow: '33' },
};

// the Ember look of the community: graphite and warm paper instead of the violet night
const EMBER_PALETTES: typeof PALETTES = {
  dark: { ...PALETTES.dark, bgA: '#1a1715', bgB: '#0e0c0b' },
  light: { ...PALETTES.light, bgA: '#fbf7f1', bgB: '#efe8dd', ink: '#17161a', ink2: 'rgba(23,22,26,.78)', ink3: 'rgba(23,22,26,.62)', ink4: 'rgba(23,22,26,.5)', card: 'rgba(40,30,20,.06)' },
};

const SANS = '"DejaVu Sans", "Liberation Sans", sans-serif';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** the text cut with «…» so that it fits `max` pixels */
function fitText(ctx: any, text: string, max: number): string {
  let t = text;
  while (t.length > 3 && ctx.measureText(t).width > max) t = `${t.slice(0, -2)}…`;
  return t;
}

export async function renderDigest(d: Digest, theme: DigestTheme = digestSettings().theme): Promise<Buffer> {
  const P = emberLook() ? EMBER_PALETTES[theme] : PALETTES[theme];
  const W = 1200;
  const H = 675;
  const canvas = new Canvas(W, H);
  const ctx: any = canvas.getContext('2d');
  const b = brand();
  const accent = /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#5a4bd1';

  // background: deep night with the brand colour glowing from the top left
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, P.bgA);
  bg.addColorStop(1, P.bgB);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(160, 40, 10, 160, 40, 700);
  glow.addColorStop(0, `${accent}${P.glow}`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = P.ink;
  ctx.font = `bold 44px ${SANS}`;
  ctx.fillText(`Неделя на ${b.name}`, 56, 92);
  ctx.fillStyle = P.ink2;
  ctx.font = `600 22px ${SANS}`;
  ctx.fillText(`${dateRu(d.from)} – ${dateRu(d.to)}`, 56, 128);

  // four numbers
  type Tone = 'up' | 'down' | 'same';
  const arrow = (pct: number | null, suffix: string): [string, Tone] => {
    const tr = trendText(pct);
    return tr ? [`${tr.text} ${suffix}`.trim(), tr.kind] : ['', 'same'];
  };
  const peakWhen = d.totals.peakAt ? new Date(d.totals.peakAt).toLocaleString('ru-RU', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz() }).replace(',', '') : '';
  const stats: [string, string, string, Tone][] = [
    [String(d.totals.players), 'игроков', ...arrow(delta(d.totals.players, d.totals.prevPlayers), 'к прошлой неделе')],
    [String(d.totals.peak), 'пик онлайна', [peakWhen, d.totals.peakServer ?? ''].filter(Boolean).join(' · '), 'same'],
    [d.totals.hours.toLocaleString('ru-RU'), 'часов в игре', ...arrow(delta(d.totals.hours, d.totals.prevHours), 'к прошлой неделе')],
    [d.totals.uptime == null ? '–' : `${String(d.totals.uptime).replace('.', ',')}%`, 'доступность', d.totals.incidents ? `${d.totals.incidents} сбоев` : 'без сбоев', d.totals.incidents ? 'down' : 'up'],
  ];
  stats.forEach(([v, k, hint, tone], i) => {
    const x = 56 + i * 276;
    ctx.fillStyle = P.card;
    ctx.beginPath();
    ctx.roundRect(x, 160, 256, 140, 22);
    ctx.fill();
    ctx.fillStyle = P.ink;
    ctx.font = `bold 52px ${SANS}`;
    ctx.fillText(v, x + 22, 228);
    ctx.fillStyle = P.ink2;
    ctx.font = `bold 20px ${SANS}`;
    ctx.fillText(k, x + 22, 260);
    ctx.fillStyle = tone === 'down' ? P.bad : tone === 'up' ? P.ok : P.ink3;
    ctx.font = `600 15px ${SANS}`;
    let short = hint;
    while (short.length > 3 && ctx.measureText(short).width > 220) short = short.slice(0, -1);
    ctx.fillText(short === hint ? short : `${short}…`, x + 22, 286);
  });

  // players per day
  const max = Math.max(1, ...d.days.map((x) => x.players));
  const bx = 56;
  const by = 340;
  const bw = 520;
  const bh = 270;
  ctx.fillStyle = P.ink2;
  ctx.font = `bold 18px ${SANS}`;
  ctx.fillText('Игроков в день', bx, by);
  const slot = bw / 7;
  const top = busiestDay(d.days.map((x) => x.players));
  d.days.forEach((x, i) => {
    const h = Math.max(4, ((bh - 70) * x.players) / max);
    const gx = bx + i * slot + 10;
    const gy = by + bh - 40 - h;
    const g = ctx.createLinearGradient(0, gy, 0, gy + h);
    g.addColorStop(0, accent);
    g.addColorStop(1, `${accent}66`);
    ctx.fillStyle = g;
    // the busiest day keeps the full colour, the rest are toned down
    ctx.globalAlpha = top < 0 || i === top ? 1 : 0.55;
    ctx.beginPath();
    ctx.roundRect(gx, gy, slot - 20, h, 10);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = P.ink;
    ctx.font = `bold 17px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(x.players), gx + (slot - 20) / 2, gy - 8);
    ctx.fillStyle = P.ink3;
    ctx.font = `600 15px ${SANS}`;
    const [, m, day] = x.day.split('-');
    ctx.fillText(`${Number(day)}.${m}`, gx + (slot - 20) / 2, by + bh - 12);
    ctx.textAlign = 'left';
  });

  // servers
  const sx = 640;
  ctx.fillStyle = P.ink2;
  ctx.font = `bold 18px ${SANS}`;
  ctx.fillText('Серверы', sx, by);
  const headW = ctx.measureText('Серверы').width;
  ctx.fillStyle = P.ink4;
  ctx.font = `600 14px ${SANS}`;
  ctx.fillText('линия: пик онлайна по дням · %: к прошлой неделе', sx + headW + 16, by);
  const { shown, hidden } = splitServers(d.servers, 4);
  // servers of one project start with the same words: show the part that tells them apart
  const names = stripCommonPrefix(shown.map((s) => s.name));
  shown.forEach((s, i) => {
    const y = by + 22 + i * 50;
    ctx.fillStyle = P.card;
    ctx.beginPath();
    ctx.roundRect(sx, y, 504, 46, 12);
    ctx.fill();
    ctx.fillStyle = P.ink;
    // up to two lines; a line that is still too wide is cut by pixels
    ctx.font = `bold 16px ${SANS}`;
    const lines = wrapName(names[i] ?? s.name, 17, 2).map((ln) => {
      let l = ln;
      while (l.length > 3 && ctx.measureText(l).width > 176) l = `${l.slice(0, -2)}…`;
      return l;
    });
    lines.forEach((ln, k) => ctx.fillText(ln, sx + 14, lines.length === 1 ? y + 27 : y + 19 + k * 16));
    // the week in one line: the highest online of each day
    const pts = sparkPoints(s.daily, 70, 20);
    const px = sx + 200;
    const py = y + 11;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach(([x, yy], k) => (k ? ctx.lineTo(px + x, py + yy) : ctx.moveTo(px + x, py + yy)));
    ctx.stroke();
    // players, and how that compares with the week before
    ctx.font = `600 16px ${SANS}`;
    ctx.fillStyle = P.ink2;
    ctx.fillText(`${s.players} игр.`, sx + 290, y + 20);
    const tr = trendText(changePct(s.players, s.prevPlayers));
    if (tr) {
      ctx.font = `600 13px ${SANS}`;
      ctx.fillStyle = tr.kind === 'down' ? P.bad : tr.kind === 'up' ? P.ok : P.ink3;
      ctx.fillText(tr.text, sx + 290, y + 36);
    }
    ctx.font = `600 16px ${SANS}`;
    const ok = s.incidents === 0;
    ctx.fillStyle = ok ? P.ok : s.downMinutes >= 60 ? P.bad : P.warn;
    ctx.fillText(s.uptime == null ? '–' : `${String(s.uptime).replace('.', ',')}%`, sx + 410, y + 28);
    // the uptime as a thin bar along the bottom edge of the row
    ctx.fillStyle = P.card;
    ctx.beginPath();
    ctx.roundRect(sx + 14, y + 40, 476, 3, 1.5);
    ctx.fill();
    const bar = uptimeBar(s.uptime, 476);
    if (bar > 0) {
      ctx.fillStyle = ok ? P.ok : s.downMinutes >= 60 ? P.bad : P.warn;
      ctx.beginPath();
      ctx.roundRect(sx + 14, y + 40, bar, 3, 1.5);
      ctx.fill();
    }
  });
  // too many servers for the picture: one row says how many more there are
  if (hidden.length) {
    const y = by + 22 + shown.length * 50;
    ctx.fillStyle = P.card;
    ctx.beginPath();
    ctx.roundRect(sx, y, 504, 46, 12);
    ctx.fill();
    ctx.fillStyle = P.ink2;
    ctx.font = `bold 16px ${SANS}`;
    ctx.fillText(`ещё ${hidden.length} ${hidden.length === 1 ? 'сервер' : hidden.length < 5 ? 'сервера' : 'серверов'}`, sx + 14, y + 28);
    ctx.font = `600 16px ${SANS}`;
    ctx.fillStyle = P.ink3;
    ctx.fillText(`${hidden.reduce((n, x) => n + x.players, 0)} игр.`, sx + 290, y + 28);
  }
  // the hero of the week: the player with the most hours, the two after them in small print
  const rowsEnd = by + 22 + (shown.length + (hidden.length ? 1 : 0)) * 50;
  const hero = d.top[0];
  if (hero) {
    const hy = rowsEnd + 4;
    ctx.fillStyle = P.card;
    ctx.beginPath();
    ctx.roundRect(sx, hy, 504, 52, 14);
    ctx.fill();
    ctx.fillStyle = avatarColor(hero.name);
    ctx.beginPath();
    ctx.arc(sx + 32, hy + 26, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0e0c1b';
    ctx.font = `800 20px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.fillText(initialOf(hero.name), sx + 32, hy + 33);
    ctx.textAlign = 'left';
    ctx.fillStyle = P.ink4;
    ctx.font = `700 12px ${SANS}`;
    ctx.fillText('ГЕРОЙ НЕДЕЛИ', sx + 62, hy + 20);
    const others = d.top.slice(1, 3).map((p) => `${p.name} ${Math.round(p.hours)} ч`).join(' · ');
    if (others) {
      ctx.font = `600 13px ${SANS}`;
      ctx.fillStyle = P.ink3;
      ctx.textAlign = 'right';
      let o = others;
      while (o.length > 4 && ctx.measureText(o).width > 250) o = `${o.slice(0, -2)}…`;
      ctx.fillText(o, sx + 490, hy + 20);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = P.ink;
    ctx.font = `bold 19px ${SANS}`;
    ctx.fillText(fitText(ctx, hero.name, 250), sx + 62, hy + 42);
    ctx.fillStyle = accent;
    ctx.font = `bold 20px ${SANS}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(hero.hours)} ч`, sx + 490, hy + 42);
    ctx.textAlign = 'left';
  }

  // under everything: what happened this week, in up to three small pills
  let ex = 56;
  const tone = { ok: P.ok, warn: P.warn, bad: P.bad, info: accent } as const;
  for (const e of d.events) {
    ctx.font = `600 15px ${SANS}`;
    const text = fitText(ctx, e.text, 330);
    const w = ctx.measureText(text).width + 40;
    ctx.fillStyle = P.card;
    ctx.beginPath();
    ctx.roundRect(ex, 628, w, 32, 16);
    ctx.fill();
    ctx.fillStyle = tone[e.tone];
    ctx.beginPath();
    ctx.arc(ex + 16, 644, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = P.ink2;
    ctx.fillText(text, ex + 28, 649);
    ex += w + 10;
  }
  return canvas.toBuffer('png');
}

// ---------- the message ----------
const sign = (to: number) => crypto.createHmac('sha256', JWT_SECRET).update(`digest:${to}`).digest('hex').slice(0, 20);

export function digestMessage(d: Digest) {
  const base = publicBase();
  const t = d.totals;
  const lines = [
    `👥 **${t.players}** ${t.players === 1 ? 'игрок' : 'игроков'}${deltaText(delta(t.players, t.prevPlayers))}, из них новых **${t.newPlayers}**`,
    `🔥 Пик онлайна **${t.peak}**${t.peakServer ? ` на ${t.peakServer}` : ''}`,
    `⏱️ **${t.hours.toLocaleString('ru-RU')}** часов в игре${deltaText(delta(t.hours, t.prevHours))}`,
    `🟢 Доступность **${t.uptime == null ? '–' : `${String(t.uptime).replace('.', ',')}%`}**${t.incidents ? `, сбоев: ${t.incidents}` : ', без сбоев'}`,
  ];
  if (d.top.length) lines.push(`🏆 Больше всех играли: ${d.top.slice(0, 3).map((p) => `**${p.name}** (${Math.round(p.hours)} ч)`).join(', ')}`);
  if (d.rookie) lines.push(`🌱 Новичок недели: **${d.rookie.name}** (${d.rookie.hours} ч в игре)`);
  if (d.bestTime && d.bestTime.avg >= 1) lines.push(`🕘 Лучшее время зайти: **${windowText(d.bestTime)}** — в среднем ${String(d.bestTime.avg).replace('.', ',')} игроков онлайн`);
  return {
    content: '',
    mention: 'none' as const,
    // below the picture: a button to the full numbers on the site
    ...(base ? { actions: [{ label: '📈 Подробности на сайте', url: `${base}/status` }] } : {}),
    embed: {
      title: `📊 Неделя на ${brand().name}: ${dateRu(d.from)} – ${dateRu(d.to)}`,
      description: lines.join('\n'),
      color: COLORS.info,
      ...(base ? { url: `${base}/status`, image: { url: `${base}/api/digest/${d.to}-${sign(d.to)}.png` } } : {}),
      footer: { text: 'CoreGSM · итоги недели' },
      timestamp: new Date(d.to).toISOString(),
    },
  };
}

export function sendDigest(now = Date.now()): boolean {
  const s = digestSettings();
  const channel = s.channelId || alertSettings().channelId;
  if (!channel) return false;
  enqueueAlert('digest', 'Итоги недели', digestMessage(buildDigest(now)), channel);
  setSetting('digest_last_sent', String(now));
  return true;
}

/** once every 10 minutes: is it the chosen weekday and hour, and has this week's digest not gone out yet? */
export function digestDue(now = Date.now()): boolean {
  const s = digestSettings();
  if (!s.enabled) return false;
  const p = localParts(now, tz());
  return p.dow === s.weekday && p.hour === s.hour && now - s.lastSent > 2 * DAY;
}

let timer: NodeJS.Timeout | undefined;
export function startDigestTimer(): void {
  timer = setInterval(() => {
    try {
      if (digestDue()) sendDigest();
    } catch (e) {
      log.error('weekly digest failed:', (e as Error).message);
    }
  }, 10 * 60_000);
  timer.unref();
}

export function registerDigest({ app, admin }: { app: Express; admin: RequestHandler }): void {
  const payload = () => ({ ...digestSettings(), preview: buildDigest() });

  app.get('/api/digest', admin, (_req, res) => res.json(payload()));

  app.put('/api/digest', admin, (req, res) => {
    const b = z
      .object({
        enabled: z.boolean().optional(),
        channelId: z.string().regex(/^(\d{15,25})?$/).optional(),
        weekday: z.number().int().min(0).max(6).optional(),
        hour: z.number().int().min(0).max(23).optional(),
        theme: z.enum(['dark', 'light']).optional(),
      })
      .safeParse(req.body);
    if (!b.success) return res.status(400).json({ error: 'Проверьте поля' });
    if (b.data.enabled && !(b.data.channelId ?? (digestSettings().channelId || alertSettings().channelId))) {
      return res.status(400).json({ error: 'Сначала выберите канал для оповещений' });
    }
    if (b.data.enabled !== undefined) setSetting('digest_enabled', b.data.enabled ? '1' : '0');
    if (b.data.channelId !== undefined) setSetting('digest_channel', b.data.channelId);
    if (b.data.weekday !== undefined) setSetting('digest_weekday', String(b.data.weekday));
    if (b.data.hour !== undefined) setSetting('digest_hour', String(b.data.hour));
    if (b.data.theme !== undefined) setSetting('digest_theme', b.data.theme);
    res.json(payload());
  });

  app.post('/api/digest/send', admin, (_req, res) => {
    if (!sendDigest()) return res.status(400).json({ error: 'Сначала выберите канал для оповещений' });
    res.json(payload());
  });

  // the picture of a digest: the administrator's preview, or the signed address in the Discord message
  app.get('/api/digest/preview.png', admin, async (_req, res, next) => {
    try {
      res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).send(await renderDigest(buildDigest()));
    } catch (e) {
      next(e);
    }
  });
  app.get('/api/digest/:to-:sig.png', param('to'), param('sig', /^[0-9a-f]{20}$/), async (req, res, next) => {
    const to = Number(req.params.to);
    if (req.params.sig !== sign(to) || to > Date.now() + 60_000) return res.status(404).json({ error: 'Не найдено' });
    try {
      res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800, immutable' }).send(await renderDigest(buildDigest(to)));
    } catch (e) {
      next(e);
    }
  });
}
