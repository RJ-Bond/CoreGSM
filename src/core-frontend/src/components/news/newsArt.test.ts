import { describe, expect, it } from 'vitest';
import { mentionedServerIds, parseStart, serverIdOfLink, serverShots, spanText, whenFields, whenState } from './newsArt';

describe('the servers of a news', () => {
  it('finds the linked servers once, and the id of a link of the panel', () => {
    const text = 'Сервера: [Standard](https://panel.example/servers/1), [Lite](https://panel.example/servers/4), [x](/servers/1)';
    expect(mentionedServerIds(text)).toEqual([1, 4]);
    expect(serverIdOfLink('https://panel.example/servers/4')).toBe(4);
    expect(serverIdOfLink('https://panel.example/news/4')).toBeNull();
  });
  it('takes at most three pictures, the same one once', () => {
    const servers = [{ id: 1, game: 'vrising' }, { id: 4, game: 'vrising' }, { id: 2, game: 'icarus', coverUrl: '/c/2.jpg' }];
    expect(serverShots([1, 4, 2], servers, (s) => s.coverUrl ?? `/games/${s.game}.jpg`).map((s) => s.url)).toEqual(['/games/vrising.jpg', '/c/2.jpg']);
  });
});

describe('when a planned thing starts', () => {
  const sent = Date.UTC(2026, 10, 17, 18, 0); // 17.11, 21:00 in Moscow
  it('a time with «завтра» in the text and «МСК»', () => {
    expect(new Date(parseStart('В 09:00', sent, 'Завтра утром в 09:00 по МСК')!).toISOString()).toBe('2026-11-18T06:00:00.000Z');
  });
  it('a date with a time, not the date taken for a time', () => {
    expect(new Date(parseStart('12.12 в 18:30 мск', sent)!).toISOString()).toBe('2026-12-12T15:30:00.000Z');
    expect(parseStart('скоро', sent)).toBeNull();
  });
  it('soon, going on with the part done, over', () => {
    const at = Date.UTC(2026, 10, 18, 6, 0);
    expect(whenState(at, 15, at - 600_000).phase).toBe('soon');
    const on = whenState(at, 15, at + 5 * 60_000);
    expect([on.phase, spanText(on.left), Math.round(on.progress * 100)]).toEqual(['on', '10 мин', 33]);
    expect(whenState(at, 15, at + 3_600_000).phase).toBe('done');
    expect(spanText(3 * 3_600_000 + 600_000)).toBe('3 ч 10 мин');
  });
  it('finds the fields of the start and the length', () => {
    expect(whenFields([{ name: '🕘 Начало', value: 'В 09:00' }, { name: '⏳ Длительность', value: '15 минут' }])).toEqual({ start: 'В 09:00', length: '15 минут' });
  });
});
