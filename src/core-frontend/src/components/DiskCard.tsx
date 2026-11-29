import { useEffect, useState } from 'react';
import { api } from '../api';
import { confirmDialog } from '../confirm';
import { t, useI18n } from '../i18n';
import { Section, toast } from '../ui';

interface DiskReport {
  free: number | null;
  total: number | null;
  parts: { key: string; bytes: number }[];
  dataBytes: number;
  outside: number | null;
  leftovers: { bytes: number; n: number };
  beforeRestore: { bytes: number; at: number } | null;
  backups: { n: number; bytes: number; items: { name: string; size: number; createdAt: number }[] };
  forecast?: { perDay: number; daysToLow: number | null; daysToFull: number | null } | null;
}

const PART = {
  db: 'dsk.p.db', backups: 'dsk.p.backups', news: 'dsk.p.news', profiles: 'dsk.p.profiles', games: 'dsk.p.games',
  leftovers: 'dsk.p.leftovers', other: 'dsk.p.other', outside: 'dsk.p.outside',
} as const;

export const size = (n: number | null | undefined): string => {
  if (n == null) return '–';
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} ${t('sto.gb')}`;
  if (n >= 1048576) return `${Math.round(n / 1048576)} ${t('sto.mb')}`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
};

/** the backups that go when only the newest `keep` stay */
export const beyond = (items: { size: number; createdAt: number }[], keep: number) => [...items].sort((a, b) => b.createdAt - a.createdAt).slice(keep);

/** «Место на диске»: what takes the disk (a bar by part), what can be freed in one click, and what only the server can free */
export default function DiskCard() {
  useI18n();
  const [r, setR] = useState<DiskReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [leftovers, setLeftovers] = useState(true);
  const [before, setBefore] = useState(true);
  const [keep, setKeep] = useState(0);
  useEffect(() => { api<DiskReport>('/system/disk').then(setR).catch(() => undefined); }, []);
  if (!r) return null;

  const dayOld = !!r.beforeRestore && Date.now() - r.beforeRestore.at >= 86_400_000;
  const gone = keep > 0 ? beyond(r.backups.items, keep) : [];
  const goneBytes = gone.reduce((a, b) => a + b.size, 0);
  const total = (leftovers ? r.leftovers.bytes : 0) + (before && dayOld ? r.beforeRestore!.bytes : 0) + goneBytes;
  const rows = [...r.parts, ...(r.outside ? [{ key: 'outside', bytes: r.outside }] : [])].sort((a, b) => b.bytes - a.bytes);
  const used = rows.reduce((a, b) => a + b.bytes, 0) || 1;
  const nothing = r.leftovers.n === 0 && !dayOld && r.backups.n <= 1;

  const free = async () => {
    if (!(await confirmDialog({ title: t('dsk.free.confirm', { size: size(total) }), text: goneBytes ? t('dsk.free.confirmText') : undefined, confirmLabel: t('dsk.free.btn'), danger: goneBytes > 0 }))) return;
    setBusy(true);
    api<{ freed: number; report: DiskReport }>('/system/disk/clean', 'POST', { leftovers, beforeRestore: before && dayOld, ...(keep > 0 ? { keepBackups: keep } : {}) })
      .then((x) => { setR(x.report); setKeep(0); toast(t('dsk.free.done', { size: size(x.freed) })); })
      .catch((e: Error) => toast(e.message))
      .finally(() => setBusy(false));
  };

  return (
    <Section title={t('dsk.title')} description={t('dsk.text', { free: size(r.free), total: size(r.total), data: size(r.dataBytes) })}>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-line" role="img" aria-label={rows.map((p) => `${t(PART[p.key as keyof typeof PART] ?? 'dsk.p.other')} ${size(p.bytes)}`).join(', ')}>
        {rows.map((p, i) => (
          <i key={p.key} className={p.key === 'outside' ? 'bg-mute' : i % 2 ? 'bg-link' : 'bg-brand'} style={{ width: `${(p.bytes / used) * 100}%`, opacity: p.key === 'outside' ? 0.45 : 1 - i * 0.08 }} />
        ))}
      </div>
      {r.forecast && (
        <p className={`text-sm font-semibold ${r.forecast.daysToFull != null && r.forecast.daysToFull <= 7 ? 'text-warn' : 'text-mute'}`}>
          {r.forecast.daysToFull == null
            ? t('dsk.fc.stable')
            : r.forecast.daysToFull < 1
              ? t('dsk.fc.soon', { v: size(-r.forecast.perDay) })
              : t('dsk.fc.full', { v: size(-r.forecast.perDay), d: Math.round(r.forecast.daysToFull) })}
        </p>
      )}
      <ul className="divide-y divide-line">
        {rows.map((p) => (
          <li key={p.key} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
            <span className="font-extrabold">{t(PART[p.key as keyof typeof PART] ?? 'dsk.p.other')}</span>
            <span className="ml-auto font-black tabular-nums">{size(p.bytes)}</span>
          </li>
        ))}
      </ul>

      <h3 className="font-black">{t('dsk.free.title')}</h3>
      {nothing ? (
        <p className="text-sm font-semibold text-mute">{t('dsk.free.nothing')}</p>
      ) : (
        <div className="space-y-2">
          {r.leftovers.n > 0 && (
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={leftovers} onChange={(e) => setLeftovers(e.target.checked)} />
              {t('dsk.free.leftovers', { n: r.leftovers.n, size: size(r.leftovers.bytes) })}
            </label>
          )}
          {dayOld && (
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={before} onChange={(e) => setBefore(e.target.checked)} />
              {t('dsk.free.before', { size: size(r.beforeRestore!.bytes) })}
            </label>
          )}
          {r.backups.n > 1 && (
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <span>{t('dsk.free.backups')}</span>
              <select className="input w-auto" value={keep} onChange={(e) => setKeep(Number(e.target.value))}>
                <option value={0}>—</option>
                {[1, 2, 3, 5, 7].filter((n) => n < r.backups.n).map((n) => <option key={n} value={n}>{t('dsk.keep', { n })}</option>)}
              </select>
              {keep > 0 && <span className="text-sm text-mute">{t('dsk.free.backupsGo', { n: gone.length, size: size(goneBytes) })}</span>}
            </div>
          )}
          <button className="btn btn-soft btn-sm" onClick={() => void free()} disabled={busy || total === 0}>{t('dsk.free.btn')}{total > 0 ? ` · ${size(total)}` : ''}</button>
        </div>
      )}

      {r.outside != null && r.outside > 512 * 1048576 && (
        <p className="text-sm font-semibold text-mute">
          {t('dsk.outside.hint', { size: size(r.outside) })} <code className="font-mono">sudo coregsm clean</code>
        </p>
      )}
    </Section>
  );
}
