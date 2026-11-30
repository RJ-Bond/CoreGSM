import { useEffect, useRef, useState } from 'react';
import { api, type NewsReaction, type PublicNews, type PublicNewsFull, type Server } from '../../api';
import { t } from '../../i18n';
import { ago, fmtDateTime, toast } from '../../ui';
import { IconShare } from '../../icons';
import { cardOf, newsWhen, NewsCover, ReadRing, Row, WhenLine } from './PublicFeed';
import { IconCopyLink } from './NewsIcons';
import { Comments } from './Comments';
import { extractHeadings, readingMinutes, wasEdited } from './newsLogic';
import {
  ActionButtons, AffectedServers, AuthorLine, ChangesBlock, Countdown, GalleryGrid, GalleryViewer, NewsText, Reactions, StatusCards, WorkPlaque,
} from './NewsParts';

/** how far the article is read, 0…1 */
function useReadProgress(target: React.RefObject<HTMLElement | null>): number {
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const calc = () => {
      raf = 0;
      const el = target.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      setP(total <= 0 ? 0 : Math.max(0, Math.min(1, -r.top / total)));
    };
    const on = () => { if (!raf) raf = window.requestAnimationFrame(calc); };
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (raf) window.cancelAnimationFrame(raf); };
  }, [target]);
  return p;
}

/** a thin bar under the top edge that fills while the article is read, and a ring with the minutes still left */
function ReadProgress({ target, minutes }: { target: React.RefObject<HTMLElement | null>; minutes: number }) {
  const p = useReadProgress(target);
  if (p <= 0.005) return null;
  const left = Math.max(0, Math.ceil(minutes * (1 - p)));
  return (
    <>
      <div className="nw-progress" style={{ width: `${p * 100}%` }} role="progressbar" aria-label={t('nw.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} />
      {minutes >= 2 && (
        <span className={`nw-ring-float ${p >= 0.98 ? 'is-done' : ''}`}>
          <ReadRing minutes={left} progress={p} label={p >= 0.98 ? t('nw.ring.done') : t('nw.ring.left', { n: left })} />
        </span>
      )}
    </>
  );
}

/** the heading the reader is in now: the last one above the upper part of the screen */
function useActiveHeading(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join(',');
  useEffect(() => {
    if (!key) return undefined;
    const list = key.split(',');
    let raf = 0;
    const calc = () => {
      raf = 0;
      let cur: string | null = null;
      for (const id of list) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.3) cur = id;
      }
      setActive(cur);
    };
    const on = () => { if (!raf) raf = window.requestAnimationFrame(calc); };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); if (raf) window.cancelAnimationFrame(raf); };
  }, [key]);
  return active;
}

/** «Наверх» after a long scroll */
function ToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 900);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  if (!show) return null;
  const go = () => window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return <button type="button" className="nw-top" onClick={go} aria-label={t('nw.toTop')} title={t('nw.toTop')}><span aria-hidden>↑</span></button>;
}

/** one news item in full: cover, text, what changed, server cards, gallery, buttons, reactions, previous / next */
export function NewsArticle({
  item, servers, canReact, onReactions, preview = false, related = [],
}: {
  item: PublicNewsFull;
  servers: Server[] | null;
  canReact: boolean;
  onReactions: (r: NewsReaction[]) => void;
  /** the editor's «Как будет на сайте»: no navigation, no reactions */
  preview?: boolean;
  /** other news to read next («Читайте также») */
  related?: PublicNews[];
}) {
  const c = cardOf(item);
  const minutes = readingMinutes(`${c.text} ${c.fields.map((f) => f.value).join(' ')}`);
  const [viewer, setViewer] = useState<number | null>(null);
  const [coverOpen, setCoverOpen] = useState(false);
  const edited = !preview && wasEdited(item.sentAt, item.editedAt);
  const root = useRef<HTMLElement>(null);
  const headings = extractHeadings(c.text);
  const active = useActiveHeading(preview || headings.length < 3 ? [] : headings.map((h) => h.id));
  const [tocOpen, setTocOpen] = useState(false);
  // one view per tab session
  useEffect(() => {
    if (preview) return;
    const key = `nw_viewed_${item.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch { /* counted again, no harm */ }
    void api(`/news/${item.id}/view`, 'POST').catch(() => undefined);
  }, [item.id, preview]);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  // a link to a part of the page (#nw-h-3): the text is drawn after the load, so jump once it is there
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (preview || !/^nw-h-\d+$/.test(id)) return;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 150);
    return () => window.clearTimeout(timer);
  }, [preview, item.id]);

  const jump = (id: string) => {
    setTocOpen(false);
    const el = document.getElementById(id);
    if (!el) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  };
  const share = async () => {
    try {
      await navigator.share({ title: c.title, url: `${window.location.origin}/n/${item.id}` });
    } catch {
      /* closed by the person */
    }
  };

  const copy = async () => {
    try {
      // /n/<id> carries the meta tags of a link preview and sends people on to the page
      await navigator.clipboard.writeText(`${window.location.origin}/n/${item.id}`);
      toast(t('nw.copied'));
    } catch {
      toast(t('nw.copyFail'), 'err');
    }
  };

  return (
    <>
    {!preview && <a className="nw-backlink" href="/news"><span aria-hidden>←</span> {t('nw.backShort')}</a>}
    <article className="nw-article" ref={root}>
      {!preview && <ReadProgress target={root} minutes={minutes} />}
      <div className="nw-cover-zoomable">
        <NewsCover c={c} servers={servers} as="h1" tall withDate={false} />
        {c.image && !preview && <button type="button" className="nw-zoom" onClick={() => setCoverOpen(true)} aria-label={t('nw.zoomCover')} title={t('nw.zoomCover')}><span aria-hidden>⤢</span></button>}
      </div>
      <div className="nw-article-in">
        {(c.author || c.at || c.countdownAt || minutes > 0 || (c.views > 0 && !preview)) && (
          <div className="nf-meta">
            {c.author && <AuthorLine name={c.author.name} icon={c.author.icon} role={c.role} />}
            {c.at && <time className="nw-stamp" dateTime={new Date(c.at).toISOString()} title={fmtDateTime(c.at)}>{newsWhen(c.at)}</time>}
            {minutes > 0 && <span className="nw-read">{t('nw.readTime', { n: minutes })}</span>}
            {!preview && c.views > 0 && <span className="nw-read" title={t('nw.views', { n: c.views })}>👁 {c.views}</span>}
            {c.countdownAt && <Countdown at={c.countdownAt} label={c.countdownLabel} />}
            {edited && item.editedAt && <span className="nw-read" title={t('nw.updatedTip', { date: fmtDateTime(item.editedAt), n: item.edits ?? 0 })}>{t('nw.updated', { when: ago(item.editedAt) })}</span>}
          </div>
        )}
        {c.countdownAt != null && c.category === 'maintenance' && <WorkPlaque at={c.countdownAt} title={c.title} fields={c.fields} newsId={item.id} preview={preview} />}
        <WhenLine c={c} />
        <div className={headings.length >= 3 ? 'nw-split' : 'nw-plain'}>
        {headings.length >= 3 && (
          <nav className={`nw-toc ${tocOpen ? 'is-open' : ''}`} id={`nw-toc-${item.id}`} aria-label={t('nw.toc')}>
            <h2 className="nw-toc-h">{t('nw.toc')}</h2>
            <ol>
              {headings.map((h) => (
                <li key={h.id} className={`nw-toc-l${h.level}`}>
                  <button type="button" aria-current={active === h.id ? 'location' : undefined} onClick={() => jump(h.id)}>{h.text}</button>
                </li>
              ))}
            </ol>
          </nav>
        )}
        {headings.length >= 3 && !preview && (
          <>
            {tocOpen && <button type="button" className="nw-toc-scrim" aria-label={t('nw.toc.close')} onClick={() => setTocOpen(false)} />}
            <button type="button" className="nw-toc-fab" aria-expanded={tocOpen} aria-controls={`nw-toc-${item.id}`} aria-label={t('nw.toc')} title={t('nw.toc')} onClick={() => setTocOpen((v) => !v)}>
              <span aria-hidden>{tocOpen ? '✕' : '≡'}</span>
            </button>
          </>
        )}
        <div className="nw-split-main">
        {(c.text || c.fields.length > 0) && <NewsText className="nw-prose-lg" text={c.text} fields={c.fields} />}
        <ChangesBlock changes={c.changes} />
        <AffectedServers ids={c.statusIds} servers={servers} />
        <StatusCards ids={c.statusIds} servers={servers} />
        <GalleryGrid urls={c.gallery} onOpen={setViewer} />
        {(c.actions.length > 0 || c.link) && (
          <div className="nw-actions-wrap">
            <ActionButtons actions={c.actions} />
            {c.link && <a className="btn btn-soft" href={c.link} target="_blank" rel="noopener noreferrer">{t('nw.openLink')}</a>}
          </div>
        )}
        </div>
        </div>
        {!preview && (
          <>
            <div className="nw-reactbar">
              <Reactions id={item.id} reactions={item.reactions} canReact={canReact} onChange={onReactions} />
              <div className="nw-icons">
                {canShare && <button type="button" className="nw-icon-btn" onClick={() => void share()} title={t('nw.share')} aria-label={t('nw.share')}><IconShare /></button>}
                <button type="button" className="nw-icon-btn" onClick={() => void copy()} title={t('nw.copyLink')} aria-label={t('nw.copyLink')}><IconCopyLink /></button>
              </div>
            </div>
          </>
        )}
      </div>
      {!preview && c.author && (
        <div className="nw-article-in">
          <aside className="nw-authorbox" aria-label={t('nw.author.title')}>
            <AuthorLine name={c.author.name} icon={c.author.icon} role={c.role} />
            <span className="nw-authorbox-n">{t('nw.author.count', { n: item.authorCount ?? 0 })}</span>
            {item.authorId != null && (item.authorCount ?? 0) > 1 && <a className="btn btn-soft btn-sm" href={`/news?author=${item.authorId}`}>{t('nw.author.all')}</a>}
          </aside>
        </div>
      )}
      {!preview && <div className="nw-article-in"><Comments newsId={item.id} /></div>}
      {!preview && related.length > 0 && (
        <section className="nw-related" aria-label={t('nw.related')}>
          <h2 className="nw-h2">{t('nw.related')}</h2>
          <div className="nf-list nw-related-list">{related.slice(0, 3).map((n) => <Row key={n.id} c={cardOf(n)} servers={servers} />)}</div>
        </section>
      )}
      {!preview && (item.prev || item.next) && (
        <nav className="nw-prevnext" aria-label={t('nw.prevnext')}>
          {item.prev ? (
            <a href={`/news/${item.prev.id}`} className="nw-pn nw-pn-prev">
              <span className="nw-pn-kicker">← {t('nw.prev')}</span>
              <span className="nw-pn-title">{item.prev.title}</span>
            </a>
          ) : <span />}
          {item.next ? (
            <a href={`/news/${item.next.id}`} className="nw-pn nw-pn-next">
              <span className="nw-pn-kicker">{t('nw.next')} →</span>
              <span className="nw-pn-title">{item.next.title}</span>
            </a>
          ) : <span />}
        </nav>
      )}
      {!preview && <ToTop />}
      {coverOpen && c.image && <GalleryViewer urls={[c.image]} index={0} onIndex={() => undefined} onClose={() => setCoverOpen(false)} />}
      {viewer != null && c.gallery.length > 0 && <GalleryViewer urls={c.gallery} index={Math.min(viewer, c.gallery.length - 1)} onIndex={setViewer} onClose={() => setViewer(null)} />}
    </article>
    </>
  );
}
