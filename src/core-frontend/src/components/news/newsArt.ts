/**
 * The pure parts of the look of a news item (no React here, so they can be tested):
 *  - which servers a news is about: the «affected» list and the links to /servers/<id> in its text ({servers} writes them);
 *  - the pictures of those servers for the cover (instead of the drawn one), at most three and none twice;
 *  - when a planned thing starts and how long it lasts («В 09:00», «завтра в 9:00 по МСК», «12.12 в 18:00», «15 минут»), and
 *    where it is now: soon, going on (and how much is done), over.
 */

/** the ids of the servers linked in a text: «[name](https://panel/servers/3)» or «(/servers/3)» */
export function mentionedServerIds(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\]\((?:https?:\/\/[^)\s]*?)?\/servers\/(\d+)\/?\)/g)) {
    const id = Number(m[1]);
    if (Number.isInteger(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** the id of a server from a link of the panel, or null */
export function serverIdOfLink(href: string): number | null {
  const m = /^(?:https?:\/\/[^/]+)?\/servers\/(\d+)\/?(?:[?#].*)?$/.exec(href.trim());
  return m ? Number(m[1]) : null;
}

export interface ShotServer { id: number; game: string; coverUrl?: string | null; name?: string }

/** the pictures of the servers of a news (the affected first, then the linked), at most `max`, the same picture once */
export function serverShots(ids: number[], servers: ShotServer[] | null | undefined, coverOf: (s: ShotServer) => string | null, max = 3): { id: number; url: string; name: string }[] {
  const out: { id: number; url: string; name: string }[] = [];
  for (const id of ids) {
    const s = servers?.find((x) => x.id === id);
    if (!s) continue;
    const url = coverOf(s);
    if (!url || out.some((o) => o.url === url)) continue;
    out.push({ id, url, name: s.name ?? '' });
    if (out.length >= max) break;
  }
  return out;
}

// ---------- when ----------

const MSK_OFFSET = 3 * 60; // Moscow keeps UTC+3 the whole year

/**
 * The moment a field like «Начало» means. The time (HH:MM) is needed; the day is a date «12.12» / «12.12.2026», «сегодня»,
 * «завтра», «послезавтра», else the first such time after the news was sent. «МСК» / «MSK» in the field or the text: Moscow time,
 * else the time of the reader. null when there is no time.
 */
export function parseStart(value: string, sentAt: number, context = '', tzOffsetMin = new Date(sentAt).getTimezoneOffset() * -1): number | null {
  const v = value.toLowerCase();
  // «18:30», else «в 18.30» (a bare «12.12» is a date, not a time)
  const tm = /(\d{1,2}):(\d{2})/.exec(v) ?? /(?:в|at)\s*(\d{1,2})\.(\d{2})(?![.\d])/.exec(v);
  if (!tm) return null;
  const hh = Number(tm[1]), mm = Number(tm[2]);
  if (hh > 23 || mm > 59) return null;
  const msk = /мск|msk/i.test(value) || /мск|msk/i.test(context);
  const offset = msk ? MSK_OFFSET : tzOffsetMin;
  // the calendar day of the sending in the zone of the time
  const local = new Date(sentAt + offset * 60_000);
  let y = local.getUTCFullYear(), mo = local.getUTCMonth(), d = local.getUTCDate();
  const date = /(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/.exec(v.replace(tm[0], ' '));
  let fixed = false;
  if (date) {
    d = Number(date[1]); mo = Number(date[2]) - 1;
    if (date[3]) y = Number(date[3].length === 2 ? `20${date[3]}` : date[3]);
    fixed = true;
  } else if (/послезавтра/.test(v) || (!/завтра|сегодня/.test(v) && /послезавтра/.test(context.toLowerCase()))) {
    d += 2; fixed = true;
  } else if (/завтра|tomorrow/.test(v) || (!/сегодня|today/.test(v) && /завтра|tomorrow/.test(context.toLowerCase()))) {
    d += 1; fixed = true;
  } else if (/сегодня|today/.test(v)) {
    fixed = true;
  }
  let at = Date.UTC(y, mo, d, hh, mm) - offset * 60_000;
  // only a time: the first such moment after the news
  if (!fixed && at < sentAt) at += 86_400_000;
  return at;
}

export type Phase = 'soon' | 'on' | 'done';
export interface WhenState { phase: Phase; start: number; end: number | null; left: number; progress: number }

/** where a planned thing is at `now`; without a length it is «on» for an hour after the start, then over */
export function whenState(start: number, minutes: number, now: number): WhenState {
  const end = minutes > 0 ? start + minutes * 60_000 : null;
  if (now < start) return { phase: 'soon', start, end, left: start - now, progress: 0 };
  const stop = end ?? start + 3_600_000;
  if (now < stop) return { phase: 'on', start, end, left: end ? end - now : 0, progress: end ? (now - start) / (end - start) : 0 };
  return { phase: 'done', start, end, left: 0, progress: 1 };
}

/** «3 ч 10 мин», «8 мин», «меньше минуты» (English with `en`) */
export function spanText(ms: number, lang: 'ru' | 'en' = 'ru'): string {
  const u = lang === 'en' ? { lt: 'less than a minute', m: 'min', h: 'h', d: 'd' } : { lt: 'меньше минуты', m: 'мин', h: 'ч', d: 'дн' };
  const m = Math.ceil(ms / 60_000);
  if (m < 1) return u.lt;
  if (m < 60) return `${m} ${u.m}`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h >= 48) return `${Math.round(h / 24)} ${u.d}`;
  return r ? `${h} ${u.h} ${r} ${u.m}` : `${h} ${u.h}`;
}

/** the fields of a news that say when and how long («Начало», «Когда», «Время», «Длительность»…) */
export function whenFields(fields: { name: string; value: string }[]): { start?: string; length?: string } {
  const start = fields.find((f) => /начал|когда|время|старт|start|when|time/i.test(f.name) && !/длит|duration/i.test(f.name))?.value;
  const length = fields.find((f) => /длит|продолж|duration|how long/i.test(f.name))?.value;
  return { start, length };
}
