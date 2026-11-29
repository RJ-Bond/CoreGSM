import { useEffect, useState } from 'react';
import { api } from '../api';
import type { NewsServerInfo } from '../gameNews';
import { t, useI18n } from '../i18n';
import { usePoll } from '../ui';
import { EmptyState } from './GameNewsUi';

type Verdict = 'save' | 'freeze' | 'net' | 'ping_all' | 'route' | 'player_ping' | 'player';
interface Outside { state: 'down' | 'slow' | 'ok'; ping: number | null; usual: number | null }
interface Outage { from: number; to: number; players: { nick: string; country: string; ping: string }[]; verdict: Verdict; notes: { ts: number; kind: string; text: string }[]; worstMs: number; outside?: Outside | null }

/** what the panel itself saw from outside at the moment of an outage */
const outsideText = (o: Outside): string =>
  o.state === 'down' ? t('gn.in.out.down')
    : o.state === 'slow' ? t('gn.in.out.slow', { ping: o.ping ?? '?', usual: o.usual ?? '?' })
      : t('gn.in.out.ok', { ping: o.ping != null ? t('gn.in.out.pingOk', { n: o.ping }) : '' });
interface OutagesReport {
  from: number; to: number; outages: Outage[]; counts: Record<Verdict, number>; timeouts: number;
  lanes: { timeouts: number[]; freezes: number[]; saves: number[]; net: number[] };
  players: [number, number][];
}
interface MemoryReport { nowMb: number | null; perHourMb: number | null; peakMb: number | null; sinceRestartH: number | null; restarts: number; quietHour: { hour: number; players: number } | null; points: number; schedule: string[] }
interface Cohort { week: string; newcomers: number; nextDays: number; afterWeek: number | null; shortFirst: number; noCharacter: number }

const VERDICT_TONE: Record<Verdict, string> = {
  save: 'pill pill-bad', freeze: 'pill pill-bad', net: 'pill pill-warn', ping_all: 'pill pill-warn', route: 'pill pill-warn', player_ping: 'pill pill-mute', player: 'pill pill-mute',
};
const PERIODS = [24, 168] as const;
const flagOf = (code: string) => (/^[A-Z]{2}$/.test(code) ? [...code].map((c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65)).join('') : '');
const clock = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dayClock = (ts: number) => new Date(ts).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const gb = (mb: number) => (mb / 1024).toFixed(1);
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–');

/** the timeline: one lane per kind of event and the online of the plugin under them */
function Timeline({ r }: { r: OutagesReport }) {
  const W = 1000, lane = 22, top = 6;
  const lanes: { key: keyof OutagesReport['lanes']; color: string }[] = [
    { key: 'timeouts', color: 'rgb(var(--bad))' }, { key: 'freezes', color: 'rgb(var(--warn))' },
    { key: 'saves', color: 'rgb(var(--brand-2))' }, { key: 'net', color: 'rgb(var(--link))' },
  ];
  const H = top + lanes.length * lane + 44;
  const x = (ts: number) => ((ts - r.from) / Math.max(1, r.to - r.from)) * W;
  const maxP = Math.max(1, ...r.players.map((p) => p[1]));
  const line = r.players.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${(H - 4 - (p[1] / maxP) * 36).toFixed(1)}`).join(' ');
  const span = r.to - r.from;
  const tickStep = span > 3 * 86_400_000 ? 86_400_000 : 3 * 3_600_000;
  const ticks: number[] = [];
  for (let ts = Math.ceil(r.from / tickStep) * tickStep; ts <= r.to; ts += tickStep) ticks.push(ts);
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W + 110} ${H + 16}`} className="w-full min-w-[560px]" role="img" aria-label={t('gn.in.title')}>
        {lanes.map((l, i) => (
          <g key={l.key}>
            <text x={0} y={top + i * lane + 14} fontSize="12" fontWeight="700" fill="rgb(var(--mute))">{t(`gn.in.lane.${l.key}` as 'gn.in.lane.timeouts')}</text>
            <line x1={110} x2={110 + W} y1={top + i * lane + 10} y2={top + i * lane + 10} stroke="rgb(var(--line))" />
            {r.lanes[l.key].map((ts, j) => <circle key={j} cx={110 + x(ts)} cy={top + i * lane + 10} r={l.key === 'timeouts' ? 4 : 5} fill={l.color} opacity={0.85}><title>{dayClock(ts)}</title></circle>)}
          </g>
        ))}
        <text x={0} y={H - 12} fontSize="12" fontWeight="700" fill="rgb(var(--mute))">{t('gn.in.lane.players')}</text>
        {line && <path d={line} transform="translate(110,0)" fill="none" stroke="rgb(var(--ok))" strokeWidth="1.5" opacity="0.7" />}
        {ticks.map((ts) => (
          <text key={ts} x={110 + x(ts)} y={H + 12} fontSize="11" textAnchor="middle" fill="rgb(var(--mute))">
            {tickStep >= 86_400_000 ? new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short' }) : new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </text>
        ))}
      </svg>
    </div>
  );
}

function Outages({ server }: { server: number }) {
  const [hours, setHours] = useState<(typeof PERIODS)[number]>(24);
  const [r, setR] = useState<OutagesReport | null>(null);
  const [shown, setShown] = useState(10);
  const load = () => api<OutagesReport>(`/game-news/outages?server=${server}&hours=${hours}`).then(setR).catch(() => undefined);
  usePoll(load, 60_000);
  useEffect(() => { setR(null); setShown(10); void load(); }, [server, hours]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-bold text-mute">{r ? t('gn.in.sum', { n: r.outages.length }) : ''}</span>
        <div className="seg" role="group" aria-label={t('gn.cn.period')}>
          {PERIODS.map((h) => <button key={h} type="button" className="seg-item" aria-pressed={hours === h} onClick={() => setHours(h)}>{t(`gn.mt.p.${h}` as 'gn.mt.p.24')}</button>)}
        </div>
      </div>
      {!r && <div className="skeleton h-28 rounded-xl" aria-busy="true" />}
      {r && <Timeline r={r} />}
      {r && r.outages.length === 0 && <EmptyState scene="chart" title={t('gn.in.empty')} hint={t('gn.in.emptyHint')} />}
      {r && r.outages.length > 0 && (
        <ul className="divide-y divide-line">
          {r.outages.slice(0, shown).map((o) => (
            <li key={o.from} className="space-y-1 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-black tabular-nums">{hours > 24 ? dayClock(o.from) : clock(o.from)}</span>
                <span className={VERDICT_TONE[o.verdict]}>{t(`gn.in.v.${o.verdict}` as 'gn.in.v.save')}</span>
                <span className="font-semibold text-mute">{t('gn.in.players', { n: o.players.length })}: {o.players.map((p) => `${flagOf(p.country)}${p.country ? ' ' : ''}${p.nick}`).join(', ')}</span>
                {o.worstMs >= 1000 && <span className="text-xs font-semibold text-mute">· {t('gn.in.worst', { s: (o.worstMs / 1000).toFixed(1) })}</span>}
              </div>
              <p className="text-sm text-mute">{t(`gn.in.h.${o.verdict}` as 'gn.in.h.save')}</p>
              {o.outside && <p className={`text-sm font-semibold ${o.outside.state === 'ok' ? 'text-mute' : 'text-warn'}`}>{outsideText(o.outside)}</p>}
              {o.notes.length > 0 && (
                <ul className="space-y-0.5 text-xs font-semibold text-mute">
                  {o.notes.slice(0, 4).map((n, i) => <li key={i} className="wrap-break-word"><span className="tabular-nums">{clock(n.ts)}</span> {n.text}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {r && r.outages.length > shown && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShown((n) => n + 20)}>{t('gn.in.more')}</button>}
    </div>
  );
}

function Memory({ server }: { server: number }) {
  const [m, setM] = useState<MemoryReport | null>(null);
  useEffect(() => { setM(null); void api<MemoryReport>(`/game-news/memory?server=${server}`).then(setM).catch(() => undefined); }, [server]);
  if (!m) return <div className="skeleton h-24 rounded-xl" aria-busy="true" />;
  if (m.nowMb == null || m.points < 30) return <p className="text-sm font-semibold text-mute">{t('gn.mem.empty')}</p>;
  const perDay = m.perHourMb != null ? (m.perHourMb * 24) / 1024 : null;
  const grows = perDay != null && perDay >= 0.5;
  const tiles = [
    { k: t('gn.mem.now'), v: `${gb(m.nowMb)} ${t('gn.mt.gb')}` },
    { k: t('gn.mem.growth'), v: m.perHourMb != null ? t('gn.mem.perHour', { v: (m.perHourMb / 1024).toFixed(2) }) : '–', sub: perDay != null ? t('gn.mem.perDay', { v: perDay.toFixed(1) }) : undefined },
    { k: t('gn.mem.since'), v: m.sinceRestartH != null ? t('gn.mem.hours', { n: Math.round(m.sinceRestartH) }) : '–' },
    { k: t('gn.mem.quiet'), v: m.quietHour ? t('gn.mem.quietV', { h: String(m.quietHour.hour).padStart(2, '0'), n: m.quietHour.players }) : '–' },
  ];
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((x) => (
          <div key={x.k} className="rounded-2xl bg-soft p-3.5">
            <div className="text-sm font-bold text-mute">{x.k}</div>
            <div className="mt-0.5 text-xl font-black tabular-nums">{x.v}</div>
            {x.sub && <div className="text-xs font-semibold text-mute">{x.sub}</div>}
          </div>
        ))}
      </div>
      <p className="text-sm font-semibold">
        {grows && m.quietHour ? t('gn.mem.adviceGrow', { day: perDay!.toFixed(1), h: String(m.quietHour.hour).padStart(2, '0') }) : !grows && perDay != null ? t('gn.mem.adviceFlat') : ''}
        {m.schedule.length > 0 ? ` ${t('gn.mem.adviceSet', { times: m.schedule.join(', ') })}` : ''}
      </p>
    </div>
  );
}

function Newcomers({ server }: { server: number }) {
  const [c, setC] = useState<Cohort[] | null>(null);
  useEffect(() => { setC(null); void api<{ cohorts: Cohort[] }>(`/game-news/newcomers?server=${server}`).then((r) => setC(r.cohorts)).catch(() => setC([])); }, [server]);
  if (!c) return <div className="skeleton h-20 rounded-xl" aria-busy="true" />;
  if (c.length === 0) return <p className="text-sm font-semibold text-mute">{t('gn.nc.empty')}</p>;
  const cols = ['gn.nc.new', 'gn.nc.next', 'gn.nc.after', 'gn.nc.short', 'gn.nc.noChar'] as const;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-mute">
            <th className="py-1.5 pr-3 font-bold">{t('gn.nc.week')}</th>
            {cols.map((k) => <th key={k} className="py-1.5 pr-3 text-right font-bold">{t(k)}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {c.map((w) => (
            <tr key={w.week} className="tabular-nums">
              <td className="py-1.5 pr-3 font-bold">{new Date(`${w.week}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })}</td>
              <td className="py-1.5 pr-3 text-right font-black">{w.newcomers}</td>
              <td className="py-1.5 pr-3 text-right">{w.nextDays} <span className="text-mute">({pct(w.nextDays, w.newcomers)})</span></td>
              <td className="py-1.5 pr-3 text-right">{w.afterWeek == null ? <span className="text-mute">{t('gn.nc.wait')}</span> : <>{w.afterWeek} <span className="text-mute">({pct(w.afterWeek, w.newcomers)})</span></>}</td>
              <td className="py-1.5 pr-3 text-right">{w.shortFirst}</td>
              <td className="py-1.5 pr-3 text-right">{w.noCharacter}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** «Почему вылетают игроки», the memory of the server and the newcomers: for one server with the plugin */
export function InsightsSection() {
  useI18n();
  const [servers, setServers] = useState<NewsServerInfo[] | null>(null);
  const [server, setServer] = useState(0);
  useEffect(() => {
    void api<{ servers: NewsServerInfo[] }>('/game-news').then((r) => {
      const list = r.servers.filter((s) => s.supported && s.hasToken);
      setServers(list);
      setServer((cur) => (cur && list.some((s) => s.id === cur) ? cur : list[0]?.id ?? 0));
    }).catch(() => setServers([]));
  }, []);
  if (!servers || servers.length === 0 || !server) return null;
  const pick = servers.length > 1 && (
    <select className="input w-52 py-1 text-sm" value={server} aria-label={t('gn.cn.server')} onChange={(e) => setServer(Number(e.target.value))}>
      {servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
  return (
    <>
      <section className="panel space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <h3 className="font-extrabold">{t('gn.in.title')}</h3>
            <p className="text-sm font-semibold text-mute">{t('gn.in.note')}</p>
          </div>
          {pick}
        </div>
        <Outages server={server} />
      </section>
      <section className="panel space-y-3 p-5">
        <div>
          <h3 className="font-extrabold">{t('gn.mem.title')}</h3>
          <p className="text-sm font-semibold text-mute">{t('gn.mem.note')}</p>
        </div>
        <Memory server={server} />
      </section>
      <section className="panel space-y-3 p-5">
        <div>
          <h3 className="font-extrabold">{t('gn.nc.title')}</h3>
          <p className="text-sm font-semibold text-mute">{t('gn.nc.note')}</p>
        </div>
        <Newcomers server={server} />
      </section>
    </>
  );
}
