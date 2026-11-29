/**
 * «Место на диске»: what takes the disk of the panel and what can be freed in one click.
 * The panel sees its data folder only (the database, its backups, the pictures of news, avatars, banners); the rest of the disk is
 * the system, Docker (images and the build cache) and the copies of the host command — those are freed on the server with
 * `sudo coregsm clean`, the page says how much is there.
 * Freed here, always safe: the leftovers of a backup, check or restore that broke off (.backup-stage-*, .verify-stage-*,
 * .restore-*), the database kept before the last restore (coregsm.db.before-restore, after a day) and the backups of the panel
 * beyond the newest N.
 */
import type { Express, RequestHandler } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { DATA_DIR, db } from '../db.js';
import { log } from '../logger.js';
import { BACKUP_DIR, listBackups } from './backup.js';

const DAY = 86_400_000;
const LEFTOVER = /^\.(backup-stage|verify-stage|restore-stage|restore-dec|restore-upload)-/;
const BEFORE_RESTORE = 'coregsm.db.before-restore';

/** the size of a file or a folder (all inside it); 0 when it is gone */
export function sizeOf(p: string): number {
  try {
    const st = fs.lstatSync(p);
    if (!st.isDirectory()) return st.size;
    let n = 0;
    for (const f of fs.readdirSync(p)) n += sizeOf(path.join(p, f));
    return n;
  } catch {
    return 0;
  }
}

export interface DiskPart { key: string; bytes: number }
export interface DiskReport {
  free: number | null;
  total: number | null;
  /** the data folder of the panel, by part, biggest first */
  parts: DiskPart[];
  dataBytes: number;
  /** what is on the disk outside the data folder: system, Docker, host copies */
  outside: number | null;
  /** what the page can free now */
  leftovers: { bytes: number; n: number };
  beforeRestore: { bytes: number; at: number } | null;
  backups: { n: number; bytes: number; items: { name: string; size: number; createdAt: number }[] };
  /** at the pace of the last days: how fast the free space goes and when it ends (null: not enough history) */
  forecast: DiskForecast | null;
}

export interface DiskForecast {
  /** bytes a day (negative: the free space shrinks) */
  perDay: number;
  /** days until less than 1 GB is left, and until the disk is full; null when the free space does not shrink */
  daysToLow: number | null;
  daysToFull: number | null;
}

const GB = 1024 ** 3;

/**
 * The pace of the free space by least squares over the last 7 days of the samples of the panel (one every 5 minutes), from the
 * last jump up (a cleaning frees space at once: the pace before it says nothing). At least a day and 12 samples.
 */
export function diskForecast(points: { ts: number; free: number }[], now = Date.now(), low = GB): DiskForecast | null {
  let pts = points.filter((p) => p.ts >= now - 7 * DAY && p.free != null).sort((a, b) => a.ts - b.ts);
  for (let i = pts.length - 1; i > 0; i--) {
    if (pts[i].free - pts[i - 1].free > 512 * 1048576) { pts = pts.slice(i); break; }
  }
  if (pts.length < 12 || pts[pts.length - 1].ts - pts[0].ts < DAY) return null;
  const xs = pts.map((p) => p.ts / DAY), ys = pts.map((p) => p.free);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  if (den === 0) return null;
  const perDay = num / den;
  const free = pts[pts.length - 1].free;
  // less than 50 MB a day is noise (logs, the database breathing): the space does not run out
  if (perDay > -50 * 1048576) return { perDay: Math.round(perDay), daysToLow: null, daysToFull: null };
  const days = (left: number) => Math.max(0, Math.round((left / -perDay) * 10) / 10);
  return { perDay: Math.round(perDay), daysToLow: free > low ? days(free - low) : 0, daysToFull: days(free) };
}

/** the samples of the free disk kept by the health history of the panel */
export function diskSamples(now = Date.now()): { ts: number; free: number }[] {
  try {
    return db.prepare('SELECT ts, disk_free AS free FROM health_samples WHERE disk_free IS NOT NULL AND ts >= ? ORDER BY ts').all(now - 7 * DAY) as { ts: number; free: number }[];
  } catch {
    return [];
  }
}

const ageOf = (p: string, now: number): number => {
  try { return now - fs.statSync(p).mtimeMs; } catch { return 0; }
};

/** the part of the data folder a name belongs to */
export function partOf(name: string): string {
  if (/^coregsm\.db(-wal|-shm)?$/.test(name)) return 'db';
  if (name === 'backups') return 'backups';
  if (name === 'news') return 'news';
  if (name === 'avatars' || name === 'banners') return 'profiles';
  if (name === 'games') return 'games';
  if (LEFTOVER.test(name) || name === BEFORE_RESTORE || name === 'restore-pending') return 'leftovers';
  return 'other';
}

export function diskReport(dir = DATA_DIR, now = Date.now()): DiskReport {
  const parts = new Map<string, number>();
  let leftoverBytes = 0, leftoverN = 0;
  let beforeRestore: DiskReport['beforeRestore'] = null;
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { /* no folder: nothing */ }
  for (const name of names) {
    const p = path.join(dir, name);
    const bytes = sizeOf(p);
    const part = partOf(name);
    parts.set(part, (parts.get(part) ?? 0) + bytes);
    // only what the cleaning would take: a stage younger than an hour may be a backup running right now
    if (LEFTOVER.test(name) && ageOf(p, now) >= 3_600_000) { leftoverBytes += bytes; leftoverN++; }
    if (name === BEFORE_RESTORE) {
      let at = now;
      try { at = fs.statSync(p).mtimeMs; } catch { /* keep now */ }
      beforeRestore = { bytes, at };
    }
  }
  let free: number | null = null, total: number | null = null;
  try {
    const st = fs.statfsSync(dir);
    free = Number(st.bavail) * Number(st.bsize);
    total = Number(st.blocks) * Number(st.bsize);
  } catch { /* unknown */ }
  const dataBytes = [...parts.values()].reduce((a, b) => a + b, 0);
  const items = dir === DATA_DIR ? listBackups().map((b) => ({ name: b.name, size: b.size, createdAt: b.createdAt })) : [];
  return {
    free, total,
    parts: [...parts].map(([key, bytes]) => ({ key, bytes })).filter((p) => p.bytes > 0).sort((a, b) => b.bytes - a.bytes),
    dataBytes,
    // the used space of the whole disk minus the data folder (blocks may differ a bit from the sizes of files: never below 0)
    outside: free != null && total != null ? Math.max(0, total - free - dataBytes) : null,
    leftovers: { bytes: leftoverBytes, n: leftoverN },
    beforeRestore,
    backups: { n: items.length, bytes: items.reduce((a, b) => a + b.size, 0), items },
    forecast: dir === DATA_DIR ? diskForecast(diskSamples(now), now) : null,
  };
}

/** the backups that go when only the newest `keep` stay (all kinds together, newest first) */
export function backupsBeyond<T extends { createdAt: number }>(items: T[], keep: number): T[] {
  return [...items].sort((a, b) => b.createdAt - a.createdAt).slice(Math.max(0, keep));
}

export interface CleanAsk { leftovers?: boolean; beforeRestore?: boolean; keepBackups?: number }

/** frees what was asked; the bytes freed and what was removed */
export function cleanDisk(ask: CleanAsk, dir = DATA_DIR, now = Date.now()): { freed: number; removed: string[] } {
  const removed: string[] = [];
  let freed = 0;
  const rm = (p: string) => {
    const bytes = sizeOf(p);
    fs.rmSync(p, { recursive: true, force: true });
    freed += bytes;
    removed.push(path.basename(p));
  };
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { /* nothing */ }
  // a stage younger than an hour may belong to a backup that runs right now
  if (ask.leftovers) for (const name of names) {
    if (!LEFTOVER.test(name)) continue;
    const p = path.join(dir, name);
    if (ageOf(p, now) >= 3_600_000) rm(p);
  }
  if (ask.beforeRestore) {
    const p = path.join(dir, BEFORE_RESTORE);
    try { if (now - fs.statSync(p).mtimeMs >= DAY) rm(p); } catch { /* none */ }
  }
  if (ask.keepBackups != null && ask.keepBackups >= 1 && dir === DATA_DIR) {
    for (const b of backupsBeyond(listBackups(), ask.keepBackups)) rm(path.join(BACKUP_DIR, b.name));
  }
  return { freed, removed };
}

export function registerDiskUsage({ app, admin }: { app: Express; admin: RequestHandler }): void {
  app.get('/api/system/disk', admin, (_req, res) => {
    res.json(diskReport());
  });
  app.post('/api/system/disk/clean', admin, (req, res) => {
    const b = z.object({ leftovers: z.boolean().optional(), beforeRestore: z.boolean().optional(), keepBackups: z.number().int().min(1).max(30).optional() }).safeParse(req.body);
    if (!b.success) return res.status(400).json({ error: 'Проверьте поля' });
    try {
      const r = cleanDisk(b.data);
      log.info(`disk cleaned from the panel: ${r.removed.length} items, ${Math.round(r.freed / 1048576)} MB`);
      res.json({ ...r, report: diskReport() });
    } catch (e) {
      res.status(500).json({ error: `Не удалось освободить место: ${(e as Error).message}` });
    }
  });
}
