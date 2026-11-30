import { useEffect, useRef, useState } from 'react';
import { ServerChipsCtx } from './ServerMention';
import { api, type NewsAction, type NewsCategory, type NewsChange, type NewsReaction, type Server } from '../../api';
import { t, useI18n } from '../../i18n';
import { Burst, GameAvatar, StatusPill, UserAvatar, navigate, toast, usePoll } from '../../ui';
import { IconClose } from '../../icons';
import { DiscordMd, ThemeCtx, type DTheme } from './DiscordMd';
import { CategoryIcon, ChangeIcon, PinIcon } from './NewsIcons';
import { durationMinutes, icsText } from './model';
import { CHANGE_ORDER, countdownText, fullReactions, groupChanges, toggleReaction, validActions, type RubricFilter } from './newsLogic';

/** the news text uses the panel's own colours (light and dark), not Discord's */
export const PANEL_THEME: DTheme = {
  name: 'light',
  outer: 'transparent',
  embed: 'transparent',
  embedBorder: 'transparent',
  text: 'rgb(var(--ink))',
  title: 'rgb(var(--ink))',
  muted: 'rgb(var(--mute))',
  link: 'rgb(var(--link))',
  code: 'rgb(var(--soft))',
  quote: 'rgb(var(--line))',
  spoilerHide: 'rgb(var(--soft))',
  spoilerShow: 'rgb(var(--soft))',
  mentionBg: 'rgb(var(--soft))',
  mentionFg: 'rgb(var(--link))',
  chipBg: 'rgb(var(--soft))',
};

export function NewsText({ text, fields, className = '' }: { text: string; fields?: { name: string; value: string }[]; className?: string }) {
  return (
    <ThemeCtx.Provider value={PANEL_THEME}>
      <ServerChipsCtx.Provider value>
      <div className={`nw-prose ${className}`}>
        {text && <DiscordMd text={text} />}
        {fields && fields.length > 0 && (
          <dl className="nf-fields">
            {fields.map((f, i) => (
              <div key={i}>
                <dt>{f.name}</dt>
                <dd><DiscordMd text={f.value} /></dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      </ServerChipsCtx.Provider>
    </ThemeCtx.Provider>
  );
}

// ---------- the clock: one tick per second while the tab is visible; text only ----------
export function useNow(enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = 0;
    const stop = () => window.clearInterval(timer);
    const start = () => {
      stop();
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), 1000);
    };
    const vis = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', vis);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', vis);
    };
  }, [enabled]);
  return now;
}

export function Countdown({ at, label, compact = false }: { at: number; label?: string; compact?: boolean }) {
  const { lang } = useI18n();
  const live = at > Date.now();
  const now = useNow(live);
  const done = at - now <= 0;
  return (
    <span className={`nw-countdown ${done ? 'is-done' : ''} ${compact ? 'is-compact' : ''}`} role="timer">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" />
      </svg>
      <span className="tabular-nums">{countdownText(at, now, label ?? '', lang)}</span>
    </span>
  );
}

// ---------- chips ----------
export function categoryLabel(c: NewsCategory | RubricFilter): string {
  switch (c) {
    case 'all': return t('nw.rubric.all');
    case 'announcement': return t('nw.cat.announcement');
    case 'wipe': return t('nw.cat.wipe');
    case 'update': return t('nw.cat.update');
    case 'event': return t('nw.cat.event');
    case 'maintenance': return t('nw.cat.maintenance');
    default: return t('nw.cat.other');
  }
}

/** singular form on a card: «Вайп», «Обновление» */
export function categoryOne(c: NewsCategory): string {
  switch (c) {
    case 'announcement': return t('nw.kind.announcement');
    case 'wipe': return t('nw.kind.wipe');
    case 'update': return t('nw.kind.update');
    case 'event': return t('nw.kind.event');
    case 'maintenance': return t('nw.kind.maintenance');
    default: return t('nw.kind.other');
  }
}

export function CategoryChip({ category }: { category: NewsCategory }) {
  return (
    <span className={`nw-chip nw-tone-${category}`}>
      <CategoryIcon category={category} size={14} />
      {categoryOne(category)}
    </span>
  );
}

export function PinChip() {
  return (
    <span className="nw-chip nw-chip-pin">
      <PinIcon size={13} />
      {t('nw.pinned')}
    </span>
  );
}

export function roleLabel(role: 'admin' | 'moderator' | 'player' | null | undefined): string {
  return role === 'admin' ? t('nw.role.admin') : role === 'moderator' ? t('nw.role.moderator') : '';
}

export function AuthorLine({ name, icon, role }: { name: string; icon?: string | null; role?: 'admin' | 'moderator' | 'player' | null }) {
  const url = icon && /^https?:\/\//i.test(icon) ? icon : null;
  const badge = roleLabel(role);
  return (
    <span className="nf-author">
      <UserAvatar name={name} url={url} size={24} tone="brand" />
      <span className="nw-author-name">{name}</span>
      {badge && <span className={`nw-role nw-role-${role}`}>{badge}</span>}
    </span>
  );
}

// ---------- «Что изменилось» ----------
const CHANGE_KEY = { add: 'nw.change.add', fix: 'nw.change.fix', change: 'nw.change.change', remove: 'nw.change.remove' } as const;

export function ChangesBlock({ changes }: { changes: NewsChange[] | undefined }) {
  const groups = groupChanges(changes);
  if (groups.length === 0) return null;
  return (
    <section className="nw-changes" aria-label={t('nw.changes')}>
      <h2 className="nw-h2">{t('nw.changes')}</h2>
      <div className="nw-changes-grid">
        {CHANGE_ORDER.map((k) => {
          const g = groups.find((x) => x.kind === k);
          if (!g) return null;
          return (
            <div key={k} className={`nw-change nw-change-${k}`}>
              <h3 className="nw-change-head">
                <span className="nw-change-ico"><ChangeIcon kind={k} size={16} /></span>
                {t(CHANGE_KEY[k])}
              </h3>
              <ul>
                {g.items.map((x, i) => <li key={i}><ChangeLine text={x} /></li>)}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * «Лимит слотов 40 → 60» reads as «было → стало»: the old value struck through and dim, the new one bright. Only the last part
 * before the arrow is the old value (the words before it stay plain): «Лимит слотов 40 → 60» → «Лимит слотов» «40» → «60».
 */
export function splitChange(text: string): { lead: string; was: string; now: string } | null {
  const m = /^(.*?)(\S+(?:\s?%)?)\s*(?:→|->|=>|⇒)\s*(.+)$/u.exec(text.trim());
  if (!m) return null;
  const [, lead, was, now] = m;
  if (!was || !now.trim()) return null;
  // «x2 → x3», «40 → 60», «вкл → выкл»: a word or a number; a whole phrase on the left stays as it is
  return { lead: lead.trimEnd(), was, now: now.trim() };
}

function ChangeLine({ text }: { text: string }) {
  const p = splitChange(text);
  if (!p) return <>{text}</>;
  return (
    <>
      {p.lead && <>{p.lead} </>}
      <span className="nw-was">{p.was}</span>
      <span className="nw-arrow" aria-label={t('nw.change.to')}> → </span>
      <span className="nw-now">{p.now}</span>
    </>
  );
}

// ---------- action buttons ----------
export function ActionButtons({ actions }: { actions: NewsAction[] | undefined }) {
  const list = validActions(actions);
  if (list.length === 0) return null;
  return (
    <div className="nw-actions">
      {list.map((a, i) => (
        <a key={i} className={i === 0 ? 'btn' : 'btn btn-soft'} href={a.url} target="_blank" rel="noopener noreferrer">
          {a.label}
          <span aria-hidden> ↗</span>
        </a>
      ))}
    </div>
  );
}

// ---------- gallery ----------
export function GalleryGrid({ urls, onOpen }: { urls: string[]; onOpen: (i: number) => void }) {
  const track = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  if (urls.length === 0) return null;
  const onScroll = () => {
    const el = track.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return;
    setAt(Math.max(0, Math.min(urls.length - 1, Math.round(el.scrollLeft / Math.max(1, first.offsetWidth + 10)))));
  };
  const go = (i: number) => {
    const el = track.current;
    const item = el?.children[i] as HTMLElement | undefined;
    if (el && item) el.scrollTo({ left: item.offsetLeft - el.offsetLeft, behavior: 'smooth' });
  };
  // one picture: no carousel, no dots
  if (urls.length === 1) {
    return (
      <section aria-label={t('nw.gallery')}>
        <h2 className="nw-h2">{t('nw.gallery')}</h2>
        <button type="button" className="nw-gal-item nw-gal-one" onClick={() => onOpen(0)} aria-label={t('nw.img.open', { n: 1 })}>
          <img src={urls[0]} alt="" loading="lazy" decoding="async" />
        </button>
      </section>
    );
  }
  return (
    <section aria-label={t('nw.gallery')} className="nw-carousel">
      <h2 className="nw-h2">{t('nw.gallery')} <span className="nw-gal-count">{at + 1} / {urls.length}</span></h2>
      <ul className="nw-gal-track" ref={track} onScroll={onScroll}>
        {urls.map((u, i) => (
          <li key={u + i}>
            <button type="button" className="nw-gal-item" onClick={() => onOpen(i)} aria-label={t('nw.img.open', { n: i + 1 })}>
              <img src={u} alt="" loading="lazy" decoding="async" />
            </button>
          </li>
        ))}
      </ul>
      <div className="nw-gal-dots" role="group" aria-label={t('nw.gallery')}>
        {urls.map((u, i) => (
          <button key={u + i} type="button" aria-current={i === at} aria-label={t('nw.img.open', { n: i + 1 })} onClick={() => go(i)} />
        ))}
      </div>
    </section>
  );
}

/** the picture in a modal: Esc closes, arrows switch, no transforms */
export function GalleryViewer({ urls, index, onIndex, onClose }: { urls: string[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const n = urls.length;
  const go = (d: number) => onIndex((index + d + n) % n);
  const goRef = useRef(go);
  goRef.current = go;
  const closeFn = useRef(onClose);
  closeFn.current = onClose;
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeFn.current(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goRef.current(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goRef.current(1); }
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);
  if (n === 0) return null;
  return (
    <div className="nw-viewer" role="dialog" aria-modal="true" aria-label={t('nw.gallery')} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <button ref={closeRef} type="button" className="nw-viewer-btn nw-viewer-close" onClick={onClose} aria-label={t('common.close')}><IconClose /></button>
      {n > 1 && <button type="button" className="nw-viewer-btn nw-viewer-prev" onClick={() => go(-1)} aria-label={t('nw.img.prev')}>‹</button>}
      <img className="nw-viewer-img" src={urls[index]} alt="" />
      {n > 1 && <button type="button" className="nw-viewer-btn nw-viewer-next" onClick={() => go(1)} aria-label={t('nw.img.next')}>›</button>}
      <div className="nw-viewer-count" aria-live="polite">{t('nw.img.of', { i: index + 1, n })}</div>
    </div>
  );
}

// ---------- live server cards ----------
/** public server list, refreshed with the page; failures are silent (the cards simply do not show) */
export function useNewsServers(ms = 30_000, enabled = true): Server[] | null {
  const [servers, setServers] = useState<Server[] | null>(null);
  usePoll(() => {
    if (!enabled) return undefined;
    return api<Server[]>('/servers').then((s) => { if (Array.isArray(s)) setServers(s); }).catch(() => undefined);
  }, ms);
  return servers;
}

export function StatusCards({ ids, servers }: { ids: number[]; servers: Server[] | null }) {
  if (!ids.length) return null;
  const shown = ids.map((id) => servers?.find((s) => s.id === id)).filter((s): s is Server => !!s);
  if (servers && shown.length === 0) return null;
  return (
    <section aria-label={t('nw.liveNow')}>
      <h2 className="nw-h2">{t('nw.liveNow')}</h2>
      <ul className="nw-srv-list">
        {!servers && ids.slice(0, 5).map((id) => <li key={id} className="skeleton nw-srv-skel" aria-hidden />)}
        {shown.map((s) => (
          <li key={s.id}>
            <a className="nw-srv" href={`/servers/${s.id}`}>
              <GameAvatar game={s.game} size={40} />
              <span className="nw-srv-main">
                <span className="nw-srv-name">{s.name}</span>
                <span className="nw-srv-meta">
                  <span className="tabular-nums">{s.online ? t('nw.srv.players', { n: s.players, max: s.maxPlayers }) : t('nw.srv.offline')}</span>
                  {s.online && s.ping != null && <span className="tabular-nums">{s.ping} {t('nw.srv.ms')}</span>}
                </span>
                {s.online && s.maxPlayers > 0 && <span className="nw-srv-bar" aria-hidden><i style={{ width: `${Math.min(100, Math.round((s.players / s.maxPlayers) * 100))}%` }} /></span>}
              </span>
              <StatusPill online={s.online} known={s.hasStatus} maintenance={!!s.maintenance} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** «Тех. работы»: the start with a live countdown, the length, and a button that puts it into a calendar (.ics) */
export function WorkPlaque({ at, title, fields, newsId, preview }: { at: number; title: string; fields: { name: string; value: string }[]; newsId: number; preview: boolean }) {
  useI18n();
  const now = useNow();
  const lenText = fields.find((f) => /длит|duration|how long/i.test(f.name))?.value ?? '';
  const minutes = durationMinutes(lenText);
  const left = at - now;
  const done = left <= -Math.max(15, minutes || 30) * 60_000;
  if (done) return null;
  const running = left <= 0;
  const addToCalendar = () => {
    const url = `${window.location.origin}/news/${newsId}`;
    const blob = new Blob([icsText({ title, start: at, minutes, url })], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `coregsm-${newsId}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return (
    <div className={`nw-work ${running ? 'is-on' : ''}`} role="group" aria-label={t('nw.work.title')}>
      <span className="nw-work-ico" aria-hidden>🛠️</span>
      <span className="nw-work-main">
        <b>{running ? t('nw.work.now') : t('nw.work.title')}</b>
        <span className="nw-work-sub">
          {new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
          {minutes > 0 && <> · {t('nw.work.len', { n: minutes })}</>}
        </span>
      </span>
      <Countdown at={at} compact />
      {!preview && !running && <button type="button" className="btn btn-soft btn-sm" onClick={addToCalendar}>{t('nw.work.cal')}</button>}
    </div>
  );
}

/** works in a feed card: when it starts, how long it lasts and how long is left */
export function WorkLine({ at, fields }: { at: number; fields: { name: string; value: string }[] }) {
  useI18n();
  const now = useNow();
  const minutes = durationMinutes(fields.find((f) => /длит|duration|how long/i.test(f.name))?.value ?? '');
  if (at + Math.max(15, minutes || 30) * 60_000 < now) return null;
  const running = at <= now;
  return (
    <div className={`nb-work ${running ? 'is-on' : ''}`}>
      <span aria-hidden>🛠️</span>
      <b>{running ? t('nw.work.now') : new Date(at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b>
      {minutes > 0 && <span>{t('nw.work.len', { n: minutes })}</span>}
      <Countdown at={at} compact />
    </div>
  );
}

/** the servers a news item is about: a chip each with the live state, a link to the page of the server */
export function AffectedServers({ ids, servers }: { ids: number[]; servers: Server[] | null }) {
  useI18n();
  const shown = ids.map((id) => servers?.find((s) => s.id === id)).filter((s): s is Server => !!s);
  if (shown.length === 0) return null;
  return (
    <section className="nw-affected" aria-label={t('nw.affected')}>
      <h2 className="nw-h2">{t('nw.affected')}</h2>
      <ul>
        {shown.map((s) => (
          <li key={s.id}>
            <a className="nw-chip-srv" href={`/servers/${s.id}`}>
              <i className={s.online ? 'is-on' : 'is-off'} aria-hidden />
              <span>{s.name}</span>
              <small className="tabular-nums">{s.online ? `${s.players}/${s.maxPlayers}` : t('nw.srv.offline')}</small>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- reactions ----------
export function Reactions({
  id, reactions, canReact, onChange, compact = false,
}: {
  id: number;
  reactions: NewsReaction[] | undefined;
  canReact: boolean;
  onChange: (r: NewsReaction[]) => void;
  /** in a feed card: only the reactions people have used (and mine) and a «+» that shows the rest */
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [pop, setPop] = useState<{ e: string; k: number } | null>(null);
  const all = fullReactions(reactions);
  const used = all.filter((r) => r.count > 0 || r.mine);
  const list = compact && !more ? used : all;
  const click = async (emoji: string) => {
    // a guest is sent to the sign-in instead of meeting a dead button
    if (!canReact) { navigate('/login'); return; }
    if (busy) return;
    const prev = all;
    if (!prev.find((r) => r.emoji === emoji)?.mine) setPop({ e: emoji, k: Date.now() });
    const { list: opt, next } = toggleReaction(prev, emoji);
    onChange(opt);
    setBusy(true);
    try {
      const r = await api<NewsReaction[] | { reactions?: NewsReaction[] }>(`/news/${id}/reaction`, 'PUT', { emoji: next });
      const arr = Array.isArray(r) ? r : r?.reactions;
      if (Array.isArray(arr)) onChange(fullReactions(arr));
    } catch {
      onChange(prev);
      toast(t('nw.react.error'), 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`nw-react ${compact ? 'is-compact' : ''}`}>
      <div className="nw-react-row" role="group" aria-label={t('nw.react.title')}>
        {list.map((r) => (
          <button key={r.emoji} type="button" className="nw-react-btn" aria-pressed={r.mine} title={canReact ? undefined : t('nw.react.login')} onClick={() => void click(r.emoji)}>
            <span aria-hidden className={`nw-react-emoji ${pop?.e === r.emoji ? 'is-bounce' : ''}`} key={pop?.e === r.emoji ? pop.k : 0}>{r.emoji}</span>
            {r.count > 0 && <span className={`nw-react-n tabular-nums ${pop?.e === r.emoji ? 'is-bump' : ''}`} key={pop?.e === r.emoji ? `n${pop.k}` : 'n'}>{r.count}</span>}
            {pop?.e === r.emoji && <Burst key={pop.k} count={6} radius={20} />}
            {pop?.e === r.emoji && <span key={`p${pop.k}`} className="nw-react-plus1" aria-hidden>+1</span>}
          </button>
        ))}
        {compact && (
          <button type="button" className="nw-react-btn nw-react-plus" aria-expanded={more} aria-label={t('nw.react.more')} title={t('nw.react.more')} onClick={() => setMore((v) => !v)}>
            <span aria-hidden>{more ? '−' : '＋'}</span>
            {!more && <span aria-hidden className="nw-react-say">{t('nw.react.add')}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
