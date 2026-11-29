// «Что нового»: the latest news item and planned maintenance (the events feed of all servers was removed from the main page).
import { useEffect, useState, type ReactNode } from 'react';
import { api, type PublicNews } from '../../api';
import { t, useI18n } from '../../i18n';
import { fmtDateTime, fmtTime, usePoll } from '../../ui';
import { NewsBanner, cardOf } from '../news/PublicFeed';
import { IconChevronDown } from '../../icons';
import { useAppearance } from '../../appearance';
import { StateView } from '../StateView';
import type { OverviewData } from './overviewLogic';

// v2: folded to one line by default (the block pushed the list down); a choice made since is kept
const OPEN_KEY = 'coregsm_whatsnew_open2';
const SEEN_KEY = 'coregsm_whatsnew_seen';

const seenAt = (): number => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
const markSeen = (at: number) => { try { localStorage.setItem(SEEN_KEY, String(at)); } catch { /* not remembered */ } };

export function readOpen(): boolean {
  try {
    const v = localStorage.getItem(OPEN_KEY);
    // nothing chosen yet: folded, the head shows the last news in one line
    if (v === null) return false;
    return v !== '0';
  } catch {
    return true;
  }
}
const saveOpen = (v: boolean) => {
  try {
    localStorage.setItem(OPEN_KEY, v ? '1' : '0');
  } catch {
    /* not remembered */
  }
};

/** the link of a news item (the embed address), only http(s) */
export function newsLink(n: Pick<PublicNews, 'payload'>): string | null {
  const u = n.payload?.embed?.url;
  return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null;
}

/** a plain-text teaser: markdown marks removed */
export function excerptOf(n: Pick<PublicNews, 'payload'>, max = 150): string {
  const raw = n.payload?.embed?.description || n.payload?.content || '';
  const s = raw.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^\s*[-*•]\s+/gm, '• ').replace(/[*_~`|>#]/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max).trimEnd()}…` : s;
}

/** a news teaser as nodes: markdown links, http(s) addresses and bare domains become real links (http/https only) */
export function teaserNodes(n: Pick<PublicNews, 'payload'>, max = 220): ReactNode[] {
  const raw = (n.payload?.embed?.description || n.payload?.content || '')
    .replace(/^\s*[-*•]\s+/gm, '• ')
    .replace(/[*_~`|>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const re = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)]+)|\b((?:[a-z0-9-]+\.)+(?:ru|com|net|org|io|gg|tv|me|su|рф|app|dev|xyz)(?:\/[^\s)]*)?)/giu;
  const out: ReactNode[] = [];
  let used = 0;
  let last = 0;
  let key = 0;
  const push = (text: string): boolean => {
    if (!text) return true;
    const room = max - used;
    if (room <= 0) return false;
    if (text.length > room) {
      out.push(text.slice(0, room).trimEnd() + '…');
      used = max;
      return false;
    }
    out.push(text);
    used += text.length;
    return true;
  };
  for (const m of raw.matchAll(re)) {
    const at = m.index ?? 0;
    if (!push(raw.slice(last, at))) return out;
    const label = m[1] ?? m[3] ?? m[4] ?? '';
    const href = m[2] ?? (m[3] ? m[3] : m[4] ? `https://${m[4]}` : '');
    const shown = label.length > 38 ? `${label.slice(0, 37)}…` : label;
    if (used + shown.length > max) {
      push(shown);
      return out;
    }
    out.push(
      <a key={key++} href={href} target="_blank" rel="noopener noreferrer" className="srv-new-link" onClick={(e) => e.stopPropagation()}>
        {shown}
      </a>,
    );
    used += shown.length;
    last = at + m[0].length;
  }
  push(raw.slice(last));
  return out;
}

export function WhatsNew({ open, onToggle, overview }: { open: boolean; onToggle: () => void; overview: OverviewData | null }) {
  useI18n();
  const [news, setNews] = useState<PublicNews | null | undefined>(undefined);
  const [seen, setSeen] = useState(seenAt);

  // nothing is fetched while the block is folded
  usePoll(() => {
    return api<PublicNews[]>('/news')
      .then((l) => setNews(l.find((n) => n.status === 'sent' || n.status === 'edit_queued') ?? null))
      .catch(() => setNews(null));
  }, 60_000);

  const maint = overview?.maintenance ?? [];
  const bodyId = 'srv-whatsnew-body';
  const fresh = !!news?.sentAt && news.sentAt > seen;
  // opening the block counts as reading the news
  useEffect(() => {
    if (open && news?.sentAt && news.sentAt > seen) { markSeen(news.sentAt); const id = setTimeout(() => setSeen(news.sentAt as number), 4000); return () => clearTimeout(id); }
  }, [open, news, seen]);
  const card = news ? cardOf(news) : null;
  const [{ ember }] = useAppearance();
  // Ember: a block with nothing in it is not shown; an empty half of it is not shown either
  if (ember && news === null && maint.length === 0) return null;
  return (
    <aside className={`panel srv-new ${open && news === null && maint.length === 0 ? 'srv-new-compact' : ''}`} aria-label={t('srv.new.title')}>
      <h2 className="m-0">
        <button type="button" className="srv-new-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="font-black">{t('srv.new.title')}</span>
          {ember && (news ? 1 : 0) + maint.length > 0 && <span className="srv-new-count">{(news ? 1 : 0) + maint.length}</span>}
          {fresh && <span className="srv-new-badge">{t('srv.new.fresh')}</span>}
          {/* folded: the last news in one line, the whole of it with a tap */}
          {!open && card && <span className="srv-new-peek">📰 {t('srv.new.peekDate', { title: card.title, date: news?.sentAt ? new Date(news.sentAt).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '' })}</span>}
          <span aria-hidden className={`srv-new-chev ${open ? 'open' : ''}`}><IconChevronDown /></span>
        </button>
      </h2>
      {open && news === null && maint.length === 0 && (
        <p id={bodyId} className="srv-new-quiet">{t('srv.new.quiet')}</p>
      )}
      {open && !(news === null && maint.length === 0) && (
        <div id={bodyId} className="srv-new-body">
          {!(ember && news === null) && <section>
            <h3 className="srv-new-h">{t('srv.new.news')}</h3>
            {news === undefined ? (
              <div className="skeleton h-16 rounded-2xl" aria-busy="true" />
            ) : news ? (
              card && (
                <NewsBanner c={card}>
                  <div className="nb-foot">
                    {newsLink(news) && <a href={newsLink(news)!} target="_blank" rel="noopener noreferrer" className="btn-link btn-xs">{t('srv.new.openLink')}</a>}
                    <a href="/news" className="btn-link btn-xs ml-auto">{t('srv.new.allNews')}</a>
                  </div>
                </NewsBanner>
              )
            ) : (
              <StateView bare compact title={t('srv.new.noNews')} text="" />
            )}
          </section>}

          {!(ember && maint.length === 0) && <section>
            <h3 className="srv-new-h">{t('srv.new.maint')}</h3>
            {maint.length === 0 ? (
              <StateView bare compact title={t('srv.new.noMaint')} text="" />
            ) : (
              <ul className="srv-new-list">
                {maint.map((m) => (
                  <li key={m.id}>
                    <span className={`srv-new-dot ${m.active ? 'bg-warn' : 'bg-mute'}`} aria-hidden />
                    <div className="min-w-0">
                      <div className="truncate font-extrabold">{m.name}{m.serverName ? ` · ${m.serverName}` : ''}</div>
                      <div className="text-fs-sm font-bold text-mute">
                        {m.active ? t('srv.new.until', { time: fmtDateTime(m.endTs) }) : t('srv.new.from', { from: fmtDateTime(m.startTs), to: fmtTime(m.endTs) })}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>}

        </div>
      )}
    </aside>
  );
}

/** the folded state is remembered; kept here so the page does not touch localStorage itself */
export function useWhatsNewOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(readOpen);
  return [open, () => setOpen((v) => { saveOpen(!v); return !v; })];
}
