import { useEffect, type ComponentType } from 'react';
import { IconBan, IconBolt, IconNews, IconPalette, IconServers, IconTrend, IconTrophy, IconStart, type IconProps } from '../icons';
import { t, useI18n, type TKey } from '../i18n';
import { PLAYER_NEWS, markNewsSeen } from '../playerNews';
import { PageHead, fmtDate } from '../ui';

const ICONS: Record<string, ComponentType<IconProps>> = {
  home: IconServers, server: IconStart, news: IconNews, week: IconTrophy, bans: IconBan, incident: IconTrend, look: IconPalette, speed: IconBolt,
};

/** «Что нового»: the last changes a player notices, with a way to look at each (public; the list is playerNews.ts) */
export default function UpdatesPage() {
  useI18n();
  useEffect(() => { markNewsSeen(); }, []);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHead icon={<IconBolt />} title={t('new.title')} subtitle={t('new.sub')} />
      {PLAYER_NEWS.map((batch) => (
        <section key={batch.date} className="panel p-5 sm:p-6" aria-labelledby={`new-${batch.date}`}>
          <h2 id={`new-${batch.date}`} className="t-section">{fmtDate(Date.parse(`${batch.date}T12:00:00`))}</h2>
          <ul className="mt-1 divide-y divide-line">
            {batch.items.map((item) => {
              const Icon = ICONS[item.id] ?? IconBolt;
              const title = t(`new.i.${item.id}` as TKey);
              return (
                <li key={item.id} className="flex items-start gap-3.5 py-4 last:pb-0">
                  <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-soft text-link"><Icon size={22} /></span>
                  <div className="min-w-0 flex-1">
                    <h3 className="t-card">{title}</h3>
                    <p className="mt-0.5 font-semibold text-mute">{t(`new.i.${item.id}Text` as TKey)}</p>
                    {item.href && <a className="mt-1.5 inline-flex min-h-8 items-center text-sm font-extrabold text-link underline" href={item.href} aria-label={t('new.openAria', { name: title })}>{t('new.open')}</a>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
