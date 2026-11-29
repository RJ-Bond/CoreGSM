import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { NewsServerInfo } from '../gameNews';
import { t, useI18n } from '../i18n';

const NICK_KEY = 'coregsm_gn_try_nick';
const readNick = () => { try { return localStorage.getItem(NICK_KEY) ?? ''; } catch { return ''; } };

/**
 * «Проверить в игре»: the message goes to one player only (the administrator himself), with the variables filled in as for everybody,
 * so it can be seen in the real chat of the game before it goes to all. The answer of the plugin is waited for (up to a minute).
 */
export default function TryInGame({ text }: { text: string }) {
  useI18n();
  const [servers, setServers] = useState<NewsServerInfo[]>([]);
  const [server, setServer] = useState(0);
  const [nick, setNick] = useState(readNick);
  const [state, setState] = useState<{ tone: 'mute' | 'ok' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    void api<{ servers: NewsServerInfo[] }>('/game-news').then((r) => {
      const list = r.servers.filter((s) => s.supported && s.hasToken);
      setServers(list);
      setServer(list.find((s) => s.online)?.id ?? list[0]?.id ?? 0);
    }).catch(() => undefined);
  }, []);
  if (servers.length === 0) return null;

  const show = async () => {
    const n = nick.trim();
    if (!n || !server || !text.trim()) return;
    try { localStorage.setItem(NICK_KEY, n); } catch { /* not remembered */ }
    setBusy(true);
    setState({ tone: 'mute', text: t('gn.try.wait') });
    try {
      const { id } = await api<{ id: number }>('/game-news/show', 'POST', { serverId: server, nick: n, text });
      // the plugin takes the command with its next poll (a few seconds) and reports
      for (let i = 0; i < 35 && alive.current; i++) {
        await new Promise((ok) => setTimeout(ok, 2000));
        const c = await api<{ state: string; result: string }>(`/game-news/commands/${id}`).catch(() => null);
        if (c && (c.state === 'done' || c.state === 'failed')) {
          if (alive.current) setState({ tone: c.state === 'done' ? 'ok' : 'bad', text: c.result });
          return;
        }
      }
      if (alive.current) setState({ tone: 'bad', text: t('gn.try.timeout') });
    } catch (e) {
      if (alive.current) setState({ tone: 'bad', text: (e as Error).message });
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-line p-3">
      <div className="font-extrabold">{t('gn.try.title')}</div>
      <p className="text-sm font-semibold text-mute">{t('gn.try.hint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        {servers.length > 1 && (
          <select className="input w-44 py-1 text-sm" value={server} aria-label={t('gn.cn.server')} onChange={(e) => setServer(Number(e.target.value))}>
            {servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <input className="input w-44 py-1 text-sm" value={nick} maxLength={40} placeholder={t('gn.try.nick')} aria-label={t('gn.try.nick')} onChange={(e) => setNick(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void show(); }} />
        <button type="button" className="btn btn-soft btn-sm" onClick={() => void show()} disabled={busy || !nick.trim() || !text.trim()}>{t('gn.try.send')}</button>
      </div>
      {state && <p role="status" className={`text-sm font-semibold ${state.tone === 'ok' ? 'text-ok' : state.tone === 'bad' ? 'text-bad' : 'text-mute'}`}>{state.text}</p>}
    </div>
  );
}
