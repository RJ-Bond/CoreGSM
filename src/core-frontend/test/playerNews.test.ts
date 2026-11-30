// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ru from '../src/locales/ru';
import en from '../src/locales/en';

const load = async () => { vi.resetModules(); return import('../src/playerNews'); };

beforeEach(() => localStorage.clear());

describe('«what is new» for players', () => {
  it('has both texts of every item in both languages, and the batches run newest first', async () => {
    const { PLAYER_NEWS } = await load();
    const dates = PLAYER_NEWS.map((b) => b.date);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const item of PLAYER_NEWS.flatMap((b) => b.items)) {
      for (const key of [`new.i.${item.id}`, `new.i.${item.id}Text`]) {
        expect((ru as Record<string, string>)[key], key).toBeTruthy();
        expect((en as Record<string, string>)[key], key).toBeTruthy();
      }
    }
  });

  it('says nothing on a first visit, and keeps saying nothing', async () => {
    const m = await load();
    expect(m.hasUnseenNews()).toBe(false);
    localStorage.setItem('coregsm_theme_default', 'dark');
    expect((await load()).hasUnseenNews()).toBe(false);
  });

  it('tells a visitor who has been here before, once', async () => {
    localStorage.setItem('coregsm_theme_default', 'dark');
    const m = await load();
    expect(m.hasUnseenNews()).toBe(true);
    m.markNewsSeen();
    expect(m.hasUnseenNews()).toBe(false);
  });

  it('tells again when a newer batch appears', async () => {
    localStorage.setItem('coregsm_news_seen', '2000-01-01');
    expect((await load()).hasUnseenNews()).toBe(true);
  });
});
