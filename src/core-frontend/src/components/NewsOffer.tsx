import { useState } from 'react';
import { t, useI18n } from '../i18n';
import { hasUnseenNews, markNewsSeen } from '../playerNews';

/** after an update: one small card that leads to «Что нового»; it goes away with the cross or with the visit of that page */
export function NewsOffer() {
  useI18n();
  const [show, setShow] = useState(hasUnseenNews);
  if (!show) return null;
  const done = () => { markNewsSeen(); setShow(false); };
  return (
    <aside aria-label={t('new.title')} className="pop panel panel-raised fixed bottom-24 right-4 z-60 flex w-[min(22rem,calc(100vw-2rem))] items-center gap-3 p-3 md:bottom-4 md:left-4 md:right-auto">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-black">{t('new.offer')}</div>
        <a className="text-sm font-extrabold text-link underline" href="/whatsnew" onClick={done}>{t('new.offerShow')}</a>
      </div>
      <button type="button" className="btn-icon-ghost btn-icon-sm" aria-label={t('wn.dismiss')} title={t('wn.dismiss')} onClick={done}>×</button>
    </aside>
  );
}
