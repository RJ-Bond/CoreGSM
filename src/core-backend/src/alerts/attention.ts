/**
 * «Needs attention» for administrators:
 *   GET /api/admin/attention   the list (servers down, dead deliveries, backups, certificate, update, bot, disk, queues)
 * and a check of the free disk space every 30 minutes that sends a Discord alert (once per level per day).
 */
import { systemTarget } from './alertRoute.js';
import { diskForecast, diskSamples, type DiskForecast } from '../admin/diskUsage.js';
import { COLORS } from '../discord/palette.js';
import fs from 'node:fs';
import type { Express, RequestHandler } from 'express';
import { DATA_DIR, db, getSetting, setSetting } from '../db.js';
import { alertSettings, enqueueAlert } from './alerts.js';
import { backupSettings, lastVerify, listBackups } from '../admin/backup.js';
import { botStateNow } from '../monitoring/health.js';
import { log } from '../logger.js';
import { inMaintenance } from '../maintenance.js';
import { checkCert } from '../admin/ops.js';
import { updateWaitingLabel } from '../routes/updates.js';
import { isOlder, silentMinutes } from '../gamenews/gameNewsPluginAlerts.js';
import { PLUGIN_VERSION } from '../gamenews/gameNews.js';
import { buildAttention, diskFreePct, diskLevel, shouldAlertDisk, type DiskLevel } from './attentionLogic.js';

const NAME_SQL = `COALESCE(NULLIF(s.name, ''), NULLIF(st.name, ''), NULLIF(s.display_address, ''), s.host || ':' || s.port)`;
const n = (sql: string): number => {
  try {
    return (db.prepare(sql).get() as { c: number }).c;
  } catch {
    return 0;
  }
};

function diskNow(): { free: number; total: number } | null {
  try {
    const st = fs.statfsSync(DATA_DIR);
    return { free: Number(st.bavail) * Number(st.bsize), total: Number(st.blocks) * Number(st.bsize) };
  } catch {
    return null;
  }
}

const gb = (b: number) => (b / 1024 ** 3).toFixed(1);

const safeForecast = (now: number): DiskForecast | null => {
  try { return diskForecast(diskSamples(now), now); } catch { return null; }
};

/** the low-disk message: also used by the message gallery in the admin */
export function diskEmbed(level: 'warn' | 'bad', free: number, total: number, forecast: DiskForecast | null = null) {
  // at the pace of the last days: when it ends
  const pace = forecast && forecast.daysToFull != null
    ? `\n📉 Свободное место уходит примерно на ${gb(-forecast.perDay)} ГБ в сутки: при таком темпе диск заполнится ${forecast.daysToFull < 1 ? 'меньше чем за сутки' : `примерно через ${Math.round(forecast.daysToFull)} дн.`}`
    : '';
  return {
    title: level === 'bad' ? '💾 Заканчивается место на диске' : '💾 Остаётся мало места на диске',
    description: `Свободно **${gb(free)} ГБ** из ${gb(total)} ГБ (**${diskFreePct(free, total)}%**).\nБэкапы, база и картинки хранятся на этом диске — освободите место, пока панель не начала сбоить.${pace}\n🧹 Что занимает место и кнопка очистки: «Система» → «Место на диске». На сервере: \`sudo coregsm clean\` (кеш Docker, журналы).`,
    color: level === 'bad' ? COLORS.bad : COLORS.warn,
  };
}

/** sends the low-disk alert when the level got worse or the trouble lasts for a day; returns whether it was sent */
export function checkDisk(now = Date.now()): boolean {
  const d = diskNow();
  const level = diskLevel(d?.free ?? null, d?.total ?? null);
  const last = (getSetting('disk_alert_level') as DiskLevel | null) ?? 'ok';
  const lastAt = Number(getSetting('disk_alert_at')) || 0;
  if (level === 'ok') {
    if (last !== 'ok') setSetting('disk_alert_level', 'ok');
    return false;
  }
  if (!d || !shouldAlertDisk(level, last === 'warn' || last === 'bad' ? last : 'ok', lastAt, now)) return false;
  setSetting('disk_alert_level', level);
  setSetting('disk_alert_at', String(now));
  const s = alertSettings();
  if (!systemTarget(s)) return false;
  enqueueAlert('disk', 'CoreGSM', {
    content: level === 'bad' ? (s.mention === 'everyone' ? '@everyone' : s.mention === 'here' ? '@here' : '') : '',
    mention: level === 'bad' ? s.mention : 'none',
    embed: diskEmbed(level, d.free, d.total, safeForecast(now)),
  });
  return true;
}

/** the result of the last restore check, only while the copy it concerned is still there */
function backupCheckNow(): { ok: boolean; name: string } | null {
  const v = lastVerify();
  return v && listBackups().some((b) => b.name === v.name) ? { ok: v.ok, name: v.name } : null;
}

/** the plugins that went silent and the ones that are old: for the list of what needs a look */
export function pluginSignals(now: number): { pluginsSilent: string[]; pluginsOld: number } {
  try {
    const rows = db.prepare(`SELECT t.server_id, t.last_seen, t.plugin_version, ${NAME_SQL} AS name FROM game_news_targets t JOIN servers s ON s.id = t.server_id LEFT JOIN status st ON st.server_id = s.id WHERE t.token_hash <> '' AND t.last_seen > 0`).all() as { last_seen: number; plugin_version: string; name: string }[];
    const limit = silentMinutes() * 60_000;
    const silent = rows.filter((r) => now - r.last_seen > limit);
    const old = rows.filter((r) => now - r.last_seen <= limit && isOlder(r.plugin_version, PLUGIN_VERSION));
    return { pluginsSilent: silent.map((r) => r.name), pluginsOld: old.length };
  } catch {
    return { pluginsSilent: [], pluginsOld: 0 };
  }
}

export function registerAttention({ app, admin }: { app: Express; admin: RequestHandler }): void {
  app.get('/api/admin/attention', admin, async (_req, res) => {
    const now = Date.now();
    const down = (
      db.prepare(`SELECT s.id, ${NAME_SQL} AS name FROM servers s JOIN status st ON st.server_id = s.id WHERE st.online = 0 ORDER BY name`).all() as { id: number; name: string }[]
    ).filter((r) => !inMaintenance(r.id, now)).map((r) => r.name);
    const cert = await checkCert().catch(() => null);
    const bk = backupSettings();
    const last = listBackups().reduce<number | null>((m, b) => (m == null || b.createdAt > m ? b.createdAt : m), null);
    const items = buildAttention({
      now,
      serversDown: down,
      deadDeliveries: n(`SELECT COUNT(*) AS c FROM deliveries WHERE status = 'dead' AND created_at > ${now - 7 * 86_400_000}`),
      backup: { schedule: bk.schedule, lastAt: last },
      backupCheck: backupCheckNow(),
      certDays: cert?.daysLeft ?? null,
      updateLabel: updateWaitingLabel(),
      botState: botStateNow(now) === 'none' ? 'online' : botStateNow(now),
      disk: diskNow(),
      pendingUsers: n("SELECT COUNT(*) AS c FROM users WHERE status = 'pending'"),
      ...pluginSignals(now),
      openAppeals: n("SELECT COUNT(*) AS c FROM ban_appeals WHERE status = 'open'"),
      openReports: n("SELECT COUNT(*) AS c FROM player_reports WHERE status = 'open'"),
      flaggedComments: n("SELECT COUNT(*) AS c FROM news_comments c WHERE c.status = 'visible' AND EXISTS (SELECT 1 FROM news_comment_flags f WHERE f.comment_id = c.id)"),
    });
    res.json({ at: now, items });
  });

  const tick = () => {
    try {
      checkDisk();
    } catch (e) {
      log.error('disk check failed', (e as Error).message);
    }
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 30 * 60_000).unref();
}
