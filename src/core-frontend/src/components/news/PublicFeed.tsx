import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { NewsAction, NewsCategory, NewsChange, NewsReaction, PublicNews, Server } from '../../api';
import { useI18n, t } from '../../i18n';
import { fmtDate, fmtDateTime, fmtTime, toast } from '../../ui';
import { useAuth } from '../../auth';
import { AuthorLine, CategoryChip, Countdown, NewsText, PinChip, Reactions, WorkLine, useNow } from './NewsParts';
import RubricArt from './RubricArt';
import { mentionedServerIds, parseStart, serverShots, spanText, whenFields, whenState } from './newsArt';
import { durationMinutes } from './model';
import { coverUrlOf } from '../../cover';
import { useApiQuery } from '../../ui/query';
import { IconCopyLink, IconEditPen } from './NewsIcons';
import {
  CATEGORY_HEX, categoryOf, defaultCoverBackground, galleryUrls, groupByMonth, isFresh, isGeneratedCover, isPinned, newsImage, plainExcerpt, readingMinutes,
} from './newsLogic';

/** a title with long words that have no spaces («long_name_without_spaces»): a soft break after «_» and «-» lets it wrap at a seam instead of in the middle of a word */
function breakable(text: string): ReactNode {
  const parts = text.split(/([_-])/);
  if (parts.length === 1) return text;
  return parts.map((p, i) => (i % 2 === 1 ? <span key={i}>{p}<wbr /></span> : p));
}

export { PANEL_THEME } from './NewsParts';

export interface Card {
  id: number;
  comments: number;
  views: number;
  title: string;
  text: string;
  author: { name: string; icon?: string } | null;
  role: 'admin' | 'moderator' | 'player' | null;
  image: string | null;
  link: string | null;
  accent: string;
  at: number | null;
  fields: { name: string; value: string }[];
  category: NewsCategory;
  pinned: boolean;
  gallery: string[];
  countdownAt: number | null;
  countdownLabel: string;
  changes: NewsChange[];
  actions: NewsAction[];
  statusIds: number[];
  game: string;
  reactions: NewsReaction[];
}

/** «сегодня, 14:30» / «вчера, 09:05» for the last two days, the date otherwise */
export function newsWhen(at: number): string {
  const d = new Date(at);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return t('nw.today', { time: fmtTime(at) });
  if (diff === 1) return t('nw.yesterday', { time: fmtTime(at) });
  return fmtDate(at);
}

const hex = (n: number | undefined) => `#${(n ?? 0x5b4fe0).toString(16).padStart(6, '0')}`;

/** the Ember look: the picture in front of a title is the rubric's job, not the title's */
const isPicture = (c: string) => /^\p{Extended_Pictographic}$/u.test(c);
const isGlue = (c: string) => c === '‍' || c === '️' || /^\p{Emoji_Modifier}$/u.test(c) || /^\s$/u.test(c);
const plainTitle = (title: string): string => {
  if (typeof document === 'undefined' || document.documentElement.dataset.ember !== '1') return title;
  const chars = Array.from(title);
  if (!chars.length || !isPicture(chars[0])) return title;
  let i = 0;
  while (i < chars.length && (isPicture(chars[i]) || isGlue(chars[i]))) i++;
  return chars.slice(i).join('').trim() || title;
};

export function cardOf(n: PublicNews): Card {
  const p = n.shown ?? n.payload ?? { content: '', mention: 'none' as const };
  const e = p.embed;
  const url = e?.url && /^https?:\/\//i.test(e.url) ? e.url : null;
  const at = typeof p.countdownAt === 'number' && Number.isFinite(p.countdownAt) && p.countdownAt > 0 ? p.countdownAt : null;
  return {
    id: n.id,
    title: plainTitle(e?.title || n.title || t('nw.untitled')),
    text: (e?.description || p.content || '').trim(),
    author: e?.author?.name ? { name: e.author.name, icon: e.author.iconUrl } : null,
    role: n.authorRole ?? null,
    image: newsImage(p),
    link: url,
    accent: hex(e?.color),
    at: n.sentAt,
    fields: (e?.fields ?? []).filter((f) => f.name && f.value).map((f) => ({ name: f.name, value: f.value })),
    category: categoryOf(n),
    pinned: isPinned(n),
    gallery: galleryUrls(p.gallery),
    countdownAt: at,
    countdownLabel: p.countdownLabel ?? '',
    changes: Array.isArray(p.changes) ? p.changes : [],
    actions: Array.isArray(p.actions) ? p.actions : [],
    statusIds: Array.isArray(p.statusServerIds) ? p.statusServerIds : [],
    game: typeof p.game === 'string' ? p.game : '',
    reactions: Array.isArray(n.reactions) ? n.reactions : [],
    comments: typeof n.comments === 'number' ? n.comments : 0,
    views: typeof n.views === 'number' ? n.views : 0,
  };
}

/** background of a cover: the picture, else the default cover (game artwork or a gradient) */
export function coverStyle(c: Card, servers: Server[] | null | undefined, small = false): CSSProperties {
  if (c.image) return { backgroundImage: `url("${c.image}")` };
  return { background: defaultCoverBackground({ game: c.game, statusServerIds: c.statusIds, servers, category: c.category }, small) };
}

/** no picture and no game: the panel draws the cover itself (see .nw-gen in news-page.css) */
export const hasGeneratedCover = (c: Card, servers: Server[] | null | undefined): boolean =>
  isGeneratedCover({ image: c.image, game: c.game, statusServerIds: c.statusIds, servers });

/** the colour a generated cover is drawn in: the rubric's */
const genVars = (c: Card): CSSProperties => ({ ['--gen' as string]: CATEGORY_HEX[c.category] });

/** the servers for the covers: the ones the page gave, else the list the panel keeps anyway (one request for all the cards) */
function useServerList(servers: Server[] | null | undefined): Server[] | null {
  const q = useApiQuery<Server[]>('/servers', { enabled: !servers });
  return servers ?? q.data ?? null;
}

/** the picture behind a news page without a picture of its own: the first picture of the servers it is about, if any */
export function useBackdropShot(c: Card | null, servers: Server[] | null | undefined): string | null {
  const list = useServerList(servers);
  if (!c || c.image) return null;
  return serverShots([...c.statusIds, ...mentionedServerIds(c.text)], list, (x) => coverUrlOf(x.coverUrl, x.game, false), 1)[0]?.url ?? null;
}

/** the pictures of the servers of a news side by side, cut on a slant (one, two or three) */
function Shots({ shots }: { shots: { id: number; url: string; name: string }[] }) {
  return (
    <span className={`nw-shots n${shots.length}`} aria-hidden>
      {shots.map((x) => <i key={x.id} style={{ backgroundImage: `url("${x.url}")` }} />)}
    </span>
  );
}

/**
 * What the banner of a news shows when it has no picture of its own: the pictures of the servers it is about (the affected ones and
 * the ones linked in the text), else a picture of its rubric drawn by the panel, else (a game is set) the game's cover.
 */
function useCover(c: Card, servers: Server[] | null | undefined, small = false): { cls: string; style: CSSProperties; art: ReactNode; gen: boolean } {
  const list = useServerList(servers);
  const shots = c.image ? [] : serverShots([...c.statusIds, ...mentionedServerIds(c.text)], list, (x) => coverUrlOf(x.coverUrl, x.game, small));
  if (shots.length) return { cls: 'has-shots', style: {}, art: <Shots shots={shots} />, gen: false };
  const gen = hasGeneratedCover(c, list);
  if (gen) return { cls: 'nw-gen', style: genVars(c), art: <span className="rb-wrap"><RubricArt category={c.category} /></span>, gen: true };
  return { cls: '', style: coverStyle(c, list, small), art: null, gen: false };
}

/**
 * When a planned thing of a news starts and where it is now, from its fields («Начало», «Длительность») when no countdown was set:
 * «⏳ через 3 ч 10 мин», «🔧 идёт · осталось 8 мин» with a bar of the part done, «✅ завершено».
 */
export function WhenLine({ c }: { c: Card }) {
  const { lang } = useI18n();
  const now = useNow();
  const f = whenFields(c.fields);
  const at = !c.countdownAt && f.start && c.at ? parseStart(f.start, c.at, c.text) : null;
  if (at == null) return null;
  const st = whenState(at, durationMinutes(f.length ?? ''), now);
  const when = new Date(at).toLocaleString(lang === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const till = st.end ? `–${new Date(st.end).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'ru-RU', { hour: '2-digit', minute: '2-digit' })}` : '';
  return (
    <div className={`nw-when is-${st.phase}`} role="status">
      <span className="nw-when-ico" aria-hidden>{st.phase === 'soon' ? '⏳' : st.phase === 'on' ? '🔧' : '✅'}</span>
      <b>{st.phase === 'soon' ? t('nw.when.soon', { span: spanText(st.left, lang) }) : st.phase === 'on' ? (st.end ? t('nw.when.on', { span: spanText(st.left, lang) }) : t('nw.when.onOpen')) : t('nw.when.done')}</b>
      <span className="nw-when-at">{when}{till}</span>
      {st.phase === 'on' && st.end && <span className="nw-when-bar" aria-hidden><i style={{ width: `${Math.round(st.progress * 100)}%` }} /></span>}
    </div>
  );
}

/**
 * The reading time as a small ring on a cover: the more minutes, the fuller the ring (a full ring is ten minutes and more).
 * On the news page the same ring fills as the visitor reads (see ReadRing in NewsArticle).
 */
export function ReadRing({ minutes, progress, label }: { minutes: number; progress?: number; label?: string }) {
  const part = progress ?? Math.min(1, minutes / 10);
  const r = 15;
  const len = 2 * Math.PI * r;
  return (
    <span className="nw-ring" title={label ?? t('nw.readTime', { n: minutes })} aria-label={label ?? t('nw.readTime', { n: minutes })}>
      <svg viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r={r} className="nw-ring-bg" />
        <circle cx="18" cy="18" r={r} className="nw-ring-fg" strokeDasharray={len} strokeDashoffset={len * (1 - part)} />
      </svg>
      <b>{minutes}</b>
      <small>{t('nw.minShort')}</small>
    </span>
  );
}

/** big cover with the title over a bottom gradient; used by the feed hero and by the news page */
export function NewsCover({ c, servers, as: H = 'h2', href, tall = false, withDate = true }: { c: Card; servers: Server[] | null | undefined; as?: 'h1' | 'h2'; href?: string; tall?: boolean; withDate?: boolean }) {
  const cv = useCover(c, servers);
  const gen = cv.gen;
  return (
    <div className={`nw-cover ${tall ? 'is-tall' : ''} ${gen ? 'is-gen' : ''}`} style={{ ['--nf-accent' as string]: c.accent, ...(gen ? genVars(c) : {}) }}>
      <div className={`nw-cover-bg ${cv.cls}`} data-v={gen ? c.id % 4 : undefined} style={gen ? undefined : cv.style} aria-hidden>
        {cv.art}
      </div>
      <div className="nw-cover-shade" aria-hidden />
      {c.at && <DateTile at={c.at} />}
      <div className="nw-cover-in">
        <div className="nw-cover-chips">
          {c.pinned && <PinChip />}
          <CategoryChip category={c.category} />
          {withDate && c.at && <span className="nw-chip nw-chip-date">{newsWhen(c.at)}</span>}
        </div>
        <H className="nw-cover-title">{href ? <a href={href}>{breakable(c.title)}</a> : breakable(c.title)}</H>
      </div>
    </div>
  );
}

/** the day of a news as a tile on its cover: «30» over «ноя» */
export function DateTile({ at }: { at: number }) {
  const { lang } = useI18n();
  const d = new Date(at);
  const month = d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'ru-RU', { month: 'short' }).replace('.', '');
  return (
    <time className="nw-tile" dateTime={d.toISOString()} title={fmtDateTime(at)}>
      <b>{d.getDate()}</b>
      <span>{month}</span>
    </time>
  );
}

function monthFormatter(lang: 'ru' | 'en') {
  const f = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ru-RU', { month: 'long', year: 'numeric' });
  return (y: number, m: number) => {
    const s = f.format(new Date(y, m, 1)).replace(/\s*г\.$/, '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
}


/**
 * The same news card for a narrow place (the «What's new» block of the servers page): the banner with the rubric, the
 * date and the headline, a short text under it, and whatever links the place wants to add.
 */
export function NewsBanner({ c, children }: { c: Card; children?: ReactNode }) {
  const href = `/news/${c.id}`;
  const cv = useCover(c, null);
  return (
    <article className="nb nb-compact" style={{ ['--nf-accent' as string]: c.accent }}>
      <a className={`nb-banner ${cv.cls}`} data-v={cv.gen ? c.id % 4 : undefined} href={href} style={cv.style} aria-label={c.title}>
        {cv.art}
        <span className="nb-banner-in">
          <span className="nb-chips">
            <CategoryChip category={c.category} />
            {c.at && <time className="nb-date" dateTime={new Date(c.at).toISOString()} title={fmtDate(c.at)}>{newsWhen(c.at)}</time>}
          </span>
          <h3 className="nb-title">{breakable(c.title)}</h3>
        </span>
      </a>
      <div className="nb-body">
        {(c.text || c.fields.length > 0) && <div className="nb-text"><NewsText text={c.text} fields={c.fields} /></div>}
        {children}
      </div>
    </article>
  );
}

/**
 * One news as a small article: a banner (the picture, or a cover drawn by the panel) with the rubric, the date and the
 * headline on it, and the whole text below (a list stays a list), the author and a link.
 */
function Entry({ c, servers, seen, lead = false }: { c: Card; servers: Server[] | null | undefined; lang: 'ru' | 'en'; seen: number | null; lead?: boolean }) {
  const href = `/news/${c.id}`;
  const cv = useCover(c, servers);
  // came by a link to this news (/news#n-12): it is brought into view and lights up for a moment
  const box = useRef<HTMLElement>(null);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.hash !== `#n-${c.id}`) return undefined;
    box.current?.scrollIntoView({ block: 'center' });
    setFlash(true);
    const id = window.setTimeout(() => setFlash(false), 2600);
    return () => window.clearTimeout(id);
  }, [c.id]);
  const { me } = useAuth();
  const canEdit = me?.role === 'admin' || !!me?.perms?.includes('news');
  const minutes = readingMinutes(c.text);
  const long = c.text.length > 700 || c.text.split('\n').length > 9;
  const fresh = isFresh(c.at, seen);
  // a visitor who has been here before finds what he has already seen quieter
  const read = seen != null && !fresh;
  const [rx, setRx] = useState(c.reactions);
  useEffect(() => setRx(c.reactions), [c.reactions]);
  const [open, setOpen] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/n/${c.id}`); toast(t('nw.copied')); } catch { toast(t('nw.copyFail'), 'err'); }
  };
  return (
    <article ref={box} id={`n-${c.id}`} className={`nb ${c.pinned ? 'is-pinned' : ''} ${lead ? 'is-lead' : ''} ${read ? 'is-read' : ''} ${fresh ? 'is-fresh' : ''} ${flash ? 'is-flash' : ''}`} style={{ ['--nf-accent' as string]: c.accent, ['--nw-cat' as string]: CATEGORY_HEX[c.category] }}>
      {/* the whole card is the link; the buttons and links inside the text stay clickable above it */}
      <a className="nb-stretch" href={href} tabIndex={-1} aria-label={c.title} />
      <a className={`nb-banner ${cv.cls}`} data-v={cv.gen ? c.id % 4 : undefined} href={href} style={cv.style} aria-label={c.title}>
        {cv.art}
        {c.at && <DateTile at={c.at} />}
        <span className="nb-banner-in">
          <span className="nb-chips">
            {fresh && <span className="nw-new"><i aria-hidden />{t('nw.new')}</span>}
            {c.pinned && <PinChip />}
            <CategoryChip category={c.category} />
          </span>
          {!lead && <h3 className="nb-title">{breakable(c.title)}</h3>}
        </span>
        {minutes >= 2 && <ReadRing minutes={minutes} />}
      </a>
      <div className="nb-body">
        {/* the freshest news: its headline stands beside the cover, large */}
        {lead && <h3 className="nb-title"><a href={href}>{breakable(c.title)}</a></h3>}
        {c.countdownAt != null && c.category === 'maintenance' && <WorkLine at={c.countdownAt} fields={c.fields} />}
        <WhenLine c={c} />
        {(c.text || c.fields.length > 0) && <div className={`nb-text ${long ? 'is-long' : ''} ${open ? 'is-open' : ''}`}><NewsText text={c.text} fields={c.fields} /></div>}
        {long && <button type="button" className="nb-expand" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? t('nw.collapse') : t('nw.expand')}</button>}
        {c.countdownAt != null && c.category !== 'maintenance' && <Countdown at={c.countdownAt} label={c.countdownLabel} compact />}
        <div className="nb-foot">
          <span className="nb-who">
            {c.author && <AuthorLine name={c.author.name} icon={c.author.icon} role={c.role} />}
            {(minutes > 0 || c.views > 0) && <span className="nb-ago">{[minutes > 0 ? t('nw.readTime', { n: minutes }) : '', c.views > 0 ? `👁 ${c.views}` : ''].filter(Boolean).join(' · ')}</span>}
          </span>
          <span className="nb-tools">
            <span className="nb-react"><Reactions id={c.id} reactions={rx} canReact={!!me} onChange={setRx} compact /></span>
            {c.comments > 0 && <a className="nw-cmcount" href={`${href}#comments`} aria-label={t('nw.cm.count', { n: c.comments })}>💬 {c.comments}</a>}
            <span className="nb-hover">
              <button type="button" className="nb-tool" onClick={() => void copy()} title={t('nw.copyLink')} aria-label={t('nw.copyLink')}><IconCopyLink /></button>
              {canEdit && <a className="nb-tool" href={`/admin/news/${c.id}`} title={t('nw.edit')} aria-label={t('nw.edit')}><IconEditPen /></a>}
            </span>
          </span>
        </div>
      </div>
    </article>
  );
}

/**
 * A mouse resting on a headline for a moment opens a small card under it: the cover, the headline and the first lines, so the
 * visitor sees what is inside without opening it. Touch screens have no hover: nothing changes there.
 */
function Peek({ c, servers, children }: { c: Card; servers: Server[] | null | undefined; children: ReactNode }) {
  // the card lives in a fixed layer: the list items clip what sticks out of them
  const [at, setAt] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const host = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | null>(null);
  const stop = useCallback(() => { if (timer.current != null) window.clearTimeout(timer.current); timer.current = null; }, []);
  useEffect(() => stop, [stop]);
  useEffect(() => {
    if (!at) return undefined;
    const close = () => setAt(null);
    window.addEventListener('scroll', close, { passive: true });
    return () => window.removeEventListener('scroll', close);
  }, [at]);
  const enter = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    stop();
    timer.current = window.setTimeout(() => {
      const r = host.current?.getBoundingClientRect();
      if (!r) return;
      const up = r.bottom + 280 > window.innerHeight && r.top > 300;
      setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 336)), top: up ? r.top - 8 : r.bottom + 8, up });
    }, 350);
  };
  const leave = () => { stop(); setAt(null); };
  return (
    <span className="nw-peek-host" ref={host} onPointerEnter={enter} onPointerLeave={leave} onFocus={leave}>
      {children}
      {at && createPortal(<PeekCard c={c} servers={servers} at={at} />, document.body)}
    </span>
  );
}

function PeekCard({ c, servers, at }: { c: Card; servers: Server[] | null | undefined; at: { left: number; top: number; up: boolean } }) {
  const cv = useCover(c, servers, true);
  const minutes = readingMinutes(c.text);
  const text = plainExcerpt(c.text, 220);
  return (
    <span className={`nw-peek ${at.up ? 'is-up' : ''}`} role="tooltip" style={{ left: at.left, top: at.top, ['--nw-cat' as string]: CATEGORY_HEX[c.category] }}>
      <span className={`nw-peek-cover ${cv.cls}`} data-v={cv.gen ? c.id % 4 : undefined} style={cv.style} aria-hidden>{cv.art}</span>
      <span className="nw-peek-in">
        <b className="nw-peek-title">{c.title}</b>
        {text && <span className="nw-peek-text">{text}</span>}
        <span className="nw-peek-meta">
          {c.at && <span>{newsWhen(c.at)}</span>}
          {minutes > 0 && <span>{t('nw.readTime', { n: minutes })}</span>}
        </span>
      </span>
    </span>
  );
}

export function Row({ c, servers }: { c: Card; servers: Server[] | null | undefined }) {
  const href = `/news/${c.id}`;
  const cv = useCover(c, servers, true);
  const minutes = readingMinutes(c.text);
  const likes = c.reactions.reduce((a, r) => a + r.count, 0);
  return (
    <article className="nf-item nw-item" style={{ ['--nf-accent' as string]: c.accent, ['--nw-cat' as string]: CATEGORY_HEX[c.category] }}>
      <a className={`nf-thumb nw-thumb ${cv.cls}`} data-v={cv.gen ? c.id % 4 : undefined} href={href} style={cv.style} aria-label={c.title} tabIndex={-1}>
        {cv.art}
      </a>
      <div className="nf-item-in">
        <div className="nw-chips">
          {c.pinned && <PinChip />}
          <CategoryChip category={c.category} />
          {c.at && <span className="nw-date">{newsWhen(c.at)}</span>}
        </div>
        <h3 className="nf-item-title"><Peek c={c} servers={servers}><a href={href}>{c.title}</a></Peek></h3>
        {c.text && <div className="nf-text is-clamped-2"><NewsText text={plainExcerpt(c.text, 240)} /></div>}
        <div className="nf-actions">
          {c.countdownAt && <Countdown at={c.countdownAt} label={c.countdownLabel} compact />}
          {minutes > 0 && <span className="nw-read">{t('nw.readTime', { n: minutes })}</span>}
          {likes > 0 && <span className="nw-cmcount" title={c.reactions.filter((r) => r.count > 0).map((r) => `${r.emoji} ${r.count}`).join('  ')}>♥ {likes}</span>}
          {c.views > 0 && <span className="nw-cmcount" title={t('nw.views', { n: c.views })}>👁 {c.views}</span>}
          {c.comments > 0 && <a className="nw-cmcount" href={`${href}#comments`} aria-label={t('nw.cm.count', { n: c.comments })}>💬 {c.comments}</a>}
          <a className="nw-more" href={href}>{t('nw.readShort')}<span aria-hidden> →</span></a>
        </div>
      </div>
    </article>
  );
}

/**
 * The feed: an editorial list, pinned items first and then the rest grouped by month.
 * `items` must already be ordered (pinned first, newest first) and filtered.
 */
export function PublicFeed({ items, servers, flat = false, seen = null, dense = false, plain = false }: {
  items: PublicNews[]; servers?: Server[] | null; flat?: boolean; seen?: number | null;
  /** a compact list (a small picture and the headline) instead of full articles */
  dense?: boolean;
  /** exactly the given order: no «Закреплено» section and no month groups (the feed is sorted by something else than the date) */
  plain?: boolean;
}) {
  const { lang } = useI18n();
  if (items.length === 0) return null;
  const cards = items.map(cardOf);
  const pinned = plain ? [] : cards.filter((c) => c.pinned);
  const normal = plain ? cards : cards.filter((c) => !c.pinned);
  // the first card is the lead one: a bigger cover and more of the text
  const leadId = !dense && cards.length >= 2 ? (pinned[0] ?? normal[0])?.id : undefined;
  const groups = flat || plain ? [{ key: 'all', label: '', items: normal }] : groupByMonth(normal.map((c) => ({ ...c, sentAt: c.at })), monthFormatter(lang));

  return (
    <div className={`nw-feed ne-list ${dense ? 'is-dense' : ''}`}>
      {pinned.length > 0 && (
        <section className="nw-group">
          <h2 className="ne-h"><span>{t('nw.pinned')}</span><span className="ne-h-n">{pinned.length}</span></h2>
          {pinned.map((c) => (dense ? <Row key={c.id} c={c} servers={servers} /> : <Entry key={c.id} c={c} servers={servers} lang={lang} seen={seen} lead={c.id === leadId} />))}
        </section>
      )}
      {groups.map((g) => (
        <section key={g.key} className="nw-group">
          {(g.label || pinned.length > 0) && <h2 className="ne-h"><span>{g.label || t('nw.earlier')}</span><span className="ne-h-n">{g.items.length}</span></h2>}
          {g.items.map((c) => (dense ? <Row key={c.id} c={c} servers={servers} /> : <Entry key={c.id} c={c} servers={servers} lang={lang} seen={seen} lead={c.id === leadId} />))}
        </section>
      ))}
    </div>
  );
}
