/**
 * «Что нового» for players: a short list of what a visitor notices after an update of the panel. It is written by hand and
 * holds only that; the full list of changes is CHANGELOG.md, and administrators read it after an update (WhatsNew).
 *
 * A release with something players will notice adds a batch at the top (the date of the release as its id) with texts
 * `new.i.<id>` and `new.i.<id>Text` in locales/ru.ts and en.ts. Whoever has been here before is then told once.
 */
export interface PlayerNewsItem { id: string; href?: string }
export interface PlayerNewsBatch { date: string; items: PlayerNewsItem[] }

export const PLAYER_NEWS: PlayerNewsBatch[] = [
  {
    date: '2026-11-30',
    items: [
      { id: 'home', href: '/servers' },
      { id: 'server', href: '/servers' },
      { id: 'news', href: '/news' },
      { id: 'week', href: '/community' },
      { id: 'bans', href: '/bans' },
      { id: 'incident', href: '/status' },
      { id: 'look' },
      { id: 'speed' },
    ],
  },
];

export const SEEN_KEY = 'coregsm_news_seen';
const latest = PLAYER_NEWS[0]!.date;

// read when the module loads, before the panel writes anything of its own: has this browser been here before?
// (every earlier version kept the theme of the community; a signed-in one also keeps the mark of the session)
const returning = (() => {
  try { return localStorage.getItem('coregsm_theme_default') !== null || localStorage.getItem('coregsm_signed') === '1'; } catch { return false; }
})();

/** is there something this visitor has not been told about? A first visit only remembers where it started. */
export function hasUnseenNews(): boolean {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen === latest) return false;
    if (seen === null && !returning) { localStorage.setItem(SEEN_KEY, latest); return false; }
    return true;
  } catch {
    // no storage: the offer would come back on every visit
    return false;
  }
}

export function markNewsSeen(): void {
  try { localStorage.setItem(SEEN_KEY, latest); } catch { /* private mode */ }
}
