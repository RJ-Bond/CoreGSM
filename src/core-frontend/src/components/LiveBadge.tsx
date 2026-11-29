import { useEffect, useState } from 'react';
import { t, useI18n } from '../i18n';
import { ago } from '../ui';

/** the «live» indicator in the head of a page: a pulsing dot and how fresh the data is; a click asks for fresh data when the page can */
/**
 * `staleAfter`: the badge shows only when the data is older than this (ms), in the colour of a warning — while all is fresh, a line
 * that always says «только что» tells nothing. A refresh in progress shows too.
 */
export default function LiveBadge({ at, onRefresh, busy = false, staleAfter }: { at: number; onRefresh?: () => void; busy?: boolean; staleAfter?: number }) {
  useI18n();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 5000);
    return () => window.clearInterval(id);
  }, []);
  if (!at) return null;
  const stale = staleAfter != null && Date.now() - at > staleAfter;
  if (staleAfter != null && !stale && !busy) return null;
  const text = busy ? t('d2.srv.refreshing') : t('d2.srv.updated', { ago: ago(at) });
  if (!onRefresh) return <span className="srv-live" aria-live="off"><span className="live-dot" aria-hidden />{text}</span>;
  return (
    <button type="button" className={`srv-live${stale ? ' is-stale' : ''}`} title={t('d2.srv.liveTitle')} onClick={onRefresh} aria-busy={busy || undefined}>
      <span className="live-dot" aria-hidden />
      {text}
    </button>
  );
}
