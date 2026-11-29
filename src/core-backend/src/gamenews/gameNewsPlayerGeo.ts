/**
 * The country of a player (plugin 0.18.14+): the plugin sends the address he connected from with his join or departure, the panel asks
 * a free GeoIP service (the same as for the country of a game server) and keeps only the country code, by player, for 30 days. The
 * address itself is not stored. The journal and the daily summary show the flag.
 */
import net from 'node:net';
import { db } from '../db.js';

db.exec(`
CREATE TABLE IF NOT EXISTS player_geo (
  platform_id TEXT PRIMARY KEY,
  country TEXT NOT NULL DEFAULT '',
  checked_at INTEGER NOT NULL
);
`);

const KEEP_MS = 30 * 86_400_000;
/** a known country is asked again after this (the player may have moved, or used a VPN that day) */
const REFRESH_MS = 7 * 86_400_000;

/** a public IPv4/IPv6 address (private, loopback, link-local, carrier NAT: false) */
export function publicIp(ip: string): boolean {
  if (!net.isIP(ip)) return false;
  return !/^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|22[4-9]\.|2[3-5]\d\.)/.test(ip)
    && ip !== '::1' && !/^f[cd]/i.test(ip) && !/^fe80/i.test(ip);
}

/** the country code kept for a player ("RU"), or '' */
export function playerCountry(platformId: string, now = Date.now()): string {
  if (!platformId) return '';
  const r = db.prepare('SELECT country, checked_at FROM player_geo WHERE platform_id = ?').get(platformId) as { country: string; checked_at: number } | undefined;
  return r && now - r.checked_at < KEEP_MS ? r.country : '';
}

/** "🇷🇺" for "RU" */
export function flagOf(code: string): string {
  return /^[A-Z]{2}$/.test(code) ? [...code].map((c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65)).join('') : '';
}

export function saveCountry(platformId: string, country: string, now = Date.now()): void {
  db.prepare('INSERT INTO player_geo (platform_id, country, checked_at) VALUES (?, ?, ?) ON CONFLICT(platform_id) DO UPDATE SET country = excluded.country, checked_at = excluded.checked_at').run(platformId, country, now);
  // the lines of the last two days that were written before the country was known get it
  if (country) db.prepare("UPDATE game_connections SET country = ? WHERE platform_id = ? AND country = '' AND ts >= ?").run(country, platformId, now - 2 * 86_400_000);
  db.prepare('DELETE FROM player_geo WHERE checked_at < ?').run(now - KEEP_MS);
}

const inflight = new Set<string>();
const queue: { id: string; ip: string }[] = [];
let running = false;

/** asks the country of these players when it is not known or old; the address is used for the question only */
export function lookupCountries(players: { id: string; ip: string }[], now = Date.now()): void {
  if (process.env.NODE_ENV === 'test') return;
  for (const p of players) {
    if (!p.id || !publicIp(p.ip) || inflight.has(p.id)) continue;
    const r = db.prepare('SELECT checked_at FROM player_geo WHERE platform_id = ?').get(p.id) as { checked_at: number } | undefined;
    if (r && now - r.checked_at < REFRESH_MS) continue;
    inflight.add(p.id);
    queue.push(p);
  }
  if (queue.length > 200) for (const x of queue.splice(0, queue.length - 200)) inflight.delete(x.id);
  void run();
}

// one question at a time: a join of many players must not flood the service
async function run(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (let p = queue.shift(); p; p = queue.shift()) {
      try {
        const r = await fetch(`https://ipwho.is/${encodeURIComponent(p.ip)}?fields=success,country_code`, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'CoreGSM' } });
        const j = (await r.json()) as { success?: boolean; country_code?: string };
        if (j.success && j.country_code && /^[A-Z]{2}$/i.test(j.country_code)) saveCountry(p.id, j.country_code.toUpperCase());
      } catch {
        /* no route to the service: asked again at the next join */
      } finally {
        inflight.delete(p.id);
      }
      await new Promise((ok) => setTimeout(ok, 300));
    }
  } finally {
    running = false;
  }
}
